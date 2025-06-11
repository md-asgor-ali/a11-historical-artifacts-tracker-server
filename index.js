const express = require("express");
const cors = require("cors");
require("dotenv").config();
const jwt = require("jsonwebtoken");
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");

const app = express();
const port = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// MongoDB connection URI
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.cnz4d0t.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});


// JWT middleware
const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).send({ message: "Unauthorized" });

  const token = authHeader.split(" ")[1];
  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) return res.status(403).send({ message: "Forbidden" });
    req.decoded = decoded;
    next();
  });
};

async function run() {
  try {
    await client.connect();
    const database = client.db("artifactDB");
    const artifactsCollection = database.collection("artifacts");

       // JWT Token Route
    app.post("/jwt", (req, res) => {
      const user = req.body;
      const token = jwt.sign(user, process.env.JWT_SECRET, {
        expiresIn: "2h",
      });
      res.send({ token });
    });


    // Root
    app.get("/", (req, res) => {
      res.send("Historical Artifacts Tracker Server is running!");
    });


      // Protected Route: My Artifacts
    app.get("/my-artifacts", verifyToken, async (req, res) => {
      const email = req.decoded.email;
      const artifacts = await artifactsCollection
        .find({ adderEmail: email })
        .toArray();
      res.send(artifacts);
    });

    // POST - Add a new artifact
    app.post("/artifacts", async (req, res) => {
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
    // GET - All artifacts or filtered by likedBy or adderEmail
    app.get("/artifacts", async (req, res) => {
      const { likedBy, adderEmail } = req.query;

      let query = {};
      if (likedBy) {
        query = { likedBy: { $in: [likedBy] } }; // ✅ Fix: find artifacts where likedBy includes the user
      } else if (adderEmail) {
        query = { adderEmail: adderEmail };
      }

      try {
        const artifacts = await artifactsCollection.find(query).toArray();
        res.send(artifacts);
      } catch (err) {
        res.status(500).send({ message: "Failed to fetch artifacts" });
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

    // PUT - Update entire artifact (optional)
    app.put("/artifacts/:id", async (req, res) => {
      const id = req.params.id;
      const updatedData = req.body;
      try {
        const result = await artifactsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: updatedData }
        );
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Error updating artifact" });
      }
    });

    // ✅ Update artifact (but don't overwrite likeCount, likedBy, adderEmail)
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

    // ✅ Delete an artifact
    app.delete("/artifacts/:id", async (req, res) => {
      const result = await artifactsCollection.deleteOne({
        _id: new ObjectId(req.params.id),
      });
      res.send(result);
    });

    // PATCH - Like an artifact
// PATCH - Like an artifact
app.patch("/artifacts/:id/like", async (req, res) => {
  const id = req.params.id;
  const { userEmail } = req.body;

  if (!userEmail) {
    return res.status(400).send({ message: "User email is required" });
  }

  try {
    const artifact = await artifactsCollection.findOne({
      _id: new ObjectId(id),
    });
    if (!artifact) {
      return res.status(404).send({ message: "Artifact not found" });
    }

    if (artifact.likedBy?.includes(userEmail)) {
      return res
        .status(400)
        .send({ message: "You already liked this artifact." });
    }

    const updatedLikedBy = [...(artifact.likedBy || []), userEmail];
    const updatedLikeCount = updatedLikedBy.length;

    const result = await artifactsCollection.updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          likedBy: updatedLikedBy,
          likeCount: updatedLikeCount,
        },
      }
    );

    res.send(result);
  } catch (err) {
    res.status(500).send({ message: "Error updating like" });
  }
});


    // DB Ping
    await client.db("admin").command({ ping: 1 });
    console.log("✅ Connected to MongoDB successfully");
  } catch (error) {
    console.error("❌ MongoDB connection failed:", error);
  }
}

run().catch(console.dir);

// Start server
app.listen(port, () => {
  console.log(`🚀 Server is running on port ${port}`);
});
