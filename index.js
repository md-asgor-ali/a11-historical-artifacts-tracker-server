const express = require("express");
require("dotenv").config();
const cors = require("cors");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
var admin = require("firebase-admin");

// Firebase Admin Setup
const decoded = Buffer.from(process.env.FB_SERVICE_KEY, "base64").toString(
  "utf-8"
);
var serviceAccount = JSON.parse(decoded);
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const app = express();
const port = process.env.PORT || 5000;

// Middleware
app.use(
  cors({
    origin: ["http://localhost:5173","https://historical-artifacts-tra-1d742.web.app" ],
    credentials: true,
  })
);
app.use(express.json());
app.use(cookieParser());

// JWT Middleware
const verifyJWT = async (req, res, next) => {
  const token = req?.headers?.authorization?.split(" ")[1];
  if (!token) return res.status(401).send({ message: "Unauthorized Access!" });

  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.tokenEmail = decoded.email;
    next();
  } catch (err) {
    console.error(err);
    return res.status(401).send({ message: "Unauthorized Access!" });
  }
};

// MongoDB URI
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.cnz4d0t.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
   
    const database = client.db("artifactDB");
    const artifactsCollection = database.collection("artifacts");

    // Root
    app.get("/", (req, res) => {
      res.send("Historical Artifacts Tracker Server is running!");
    });

    //  Public - All artifacts (for homepage)
    app.get("/artifacts", async (req, res) => {
      try {
        const { likedBy, name } = req.query;
        let query = {};

        if (likedBy) {
          query.likedBy = likedBy;
        }

        if (name) {
          query.name = { $regex: name, $options: "i" }; // case-insensitive name search
        }

        const artifacts = await artifactsCollection.find(query).toArray();
        res.send(artifacts);
      } catch (err) {
        res.status(500).send({ message: "Failed to fetch artifacts" });
      }
    });

    //  Protected - My Artifacts (filter by adderEmail)
    app.get("/my-artifacts", verifyJWT, async (req, res) => {
      const decodedEmail = req.tokenEmail;
      const adderEmail = req.query.adderEmail;

      if (!adderEmail || decodedEmail !== adderEmail) {
        return res.status(403).send({ message: "Forbidden access" });
      }

      try {
        const userArtifacts = await artifactsCollection
          .find({ adderEmail })
          .toArray();
        res.send(userArtifacts);
      } catch (err) {
        res.status(500).send({ message: "Failed to fetch user artifacts" });
      }
    });

    // POST - Add new artifact
    app.post("/artifacts", verifyJWT, async (req, res) => {
      const artifact = req.body;
      artifact.likeCount = 0;
      artifact.likedBy = [];
      try {
        const result = await artifactsCollection.insertOne(artifact);
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Failed to add artifact" });
      }
    });

    // Featured Artifacts Route
    app.get("/artifacts/featured", async (req, res) => {
      try {
        const featuredArtifacts = await artifactsCollection
          .find({})
          .sort({ likeCount: -1 })
          .limit(6)
          .toArray();

        res.send(featuredArtifacts);
      } catch (err) {
        console.error("Error fetching featured artifacts:", err);
        res.status(500).send({ message: "Failed to fetch featured artifacts" });
      }
    });

    // GET - Single artifact by ID
    app.get("/artifacts/:id", async (req, res) => {
      const id = req.params.id;
      try {
        const artifact = await artifactsCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!artifact) {
          return res.status(404).send({ message: "Artifact not found" });
        }
        res.send(artifact);
      } catch (err) {
        res.status(500).send({ message: "Error retrieving artifact" });
      }
    });

    // PUT - Update artifact (excluding likeCount, likedBy, adderEmail)
    app.put("/artifacts/:id", async (req, res) => {
      const id = req.params.id;
      const updateData = req.body;
      delete updateData.likeCount;
      delete updateData.likedBy;
      delete updateData.adderEmail;

      const result = await artifactsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: updateData }
      );
      res.send(result);
    });

    // DELETE - Artifact
    app.delete("/artifacts/:id", async (req, res) => {
      const result = await artifactsCollection.deleteOne({
        _id: new ObjectId(req.params.id),
      });
      res.send(result);
    });

    // PATCH - Like an artifact
    app.patch("/artifacts/:id/like", async (req, res) => {
      const id = req.params.id;
      const { userEmail } = req.body;

      try {
        const artifact = await artifactsCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!artifact) {
          return res.status(404).send({ message: "Artifact not found" });
        }

        const likedBy = artifact.likedBy || [];
        let updatedLikedBy;
        let updatedLikeCount;

        if (likedBy.includes(userEmail)) {
          // Dislike (remove user)
          updatedLikedBy = likedBy.filter((email) => email !== userEmail);
          updatedLikeCount = Math.max(0, likedBy.length - 1);
        } else {
          // Like (add user)
          updatedLikedBy = [...likedBy, userEmail];
          updatedLikeCount = likedBy.length + 1;
        }

        const result = await artifactsCollection.updateOne(
          { _id: new ObjectId(id) },
          {
            $set: {
              likedBy: updatedLikedBy,
              likeCount: updatedLikeCount,
            },
          }
        );

        res.send({
          modifiedCount: result.modifiedCount,
          hasLiked: updatedLikedBy.includes(userEmail),
          likeCount: updatedLikeCount,
        });
      } catch (err) {
        res.status(500).send({ message: "Error toggling like" });
      }
    });

    // DB Ping
    // await client.db("admin").command({ ping: 1 });
    // console.log("✅ Connected to MongoDB successfully");
  } catch (error) {
    console.error("❌ MongoDB connection failed:", error);
  }
}

run().catch(console.dir);

// Start server
app.listen(port, () => {
  console.log(`🚀 Server is running on port ${port}`);
});
