import express from "express";
import { MongoClient, ObjectId } from "mongodb";
import cors from "cors";
import "dotenv/config";
import Stripe from "stripe";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const app = express();
const PORT = process.env.PORT || 5000;

// Middlewares
app.use(express.json());
app.use(cors());

// MongoDB Connection
const client = new MongoClient(
  `mongodb://${process.env.DB_USER}:${process.env.DB_PASSWORD}@ac-yxqvwfs-shard-00-00.wwsee86.mongodb.net:27017,ac-yxqvwfs-shard-00-01.wwsee86.mongodb.net:27017,ac-yxqvwfs-shard-00-02.wwsee86.mongodb.net:27017/?ssl=true&replicaSet=atlas-11iv20-shard-0&authSource=admin`,
);

export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}

const connectedClient = await connectToMongoDB();
const database = connectedClient.db("hireloopdb");
const users = database.collection("user");
const jobs = database.collection("jobs");
const applications = database.collection("applications");
const payments = database.collection("payments");

app.get("/", (req, res) => {
  res.send("Hireloop is running");
});

// Users CRUD APIs
// সব ইউজার দেখা (প্রয়োজনে email বা role দিয়ে ফিল্টার করা যাবে)
app.get("/users", async (req, res) => {
  try {
    const query = {};
    if (req.query.email) {
      query.email = req.query.email;
    }
    if (req.query.role) {
      query.role = req.query.role;
    }
    const result = await users.find(query).toArray();
    res.send(result);
  } catch (error) {
    console.error("Error fetching users:", error);
    res.status(500).send({ message: "Failed to fetch users" });
  }
});

// নির্দিষ্ট একটি ইউজারের তথ্য দেখা
app.get("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      res.status(400).send({ message: "Invalid user ID" });
      return;
    }
    const result = await users.findOne({ _id: new ObjectId(id) });
    if (!result) {
      res.status(404).send({ message: "User not found" });
      return;
    }
    res.send(result);
  } catch (error) {
    console.error("Error fetching user:", error);
    res.status(500).send({ message: "Failed to fetch user" });
  }
});

// নতুন ইউজার ডাটাবেজে সংরক্ষণ করা (ইমেইল আগে থেকে থাকলে ডুপ্লিকেট তৈরি করবে না)
app.post("/users", async (req, res) => {
  try {
    const user = req.body;
    if (user?.email) {
      const existingUser = await users.findOne({ email: user.email });
      if (existingUser) {
        res.send({ message: "User already exists", insertedId: null });
        return;
      }
    }
    const result = await users.insertOne(user);
    res.send(result);
  } catch (error) {
    console.error("Error creating user:", error);
    res.status(500).send({ message: "Failed to create user" });
  }
});

// নির্দিষ্ট ইউজারের তথ্য আপডেট করা (যেমন role বা premium স্ট্যাটাস)
app.patch("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      res.status(400).send({ message: "Invalid user ID" });
      return;
    }
    const updatedUser = req.body;
    const result = await users.updateOne(
      { _id: new ObjectId(id) },
      { $set: updatedUser },
    );
    res.send(result);
  } catch (error) {
    console.error("Error updating user:", error);
    res.status(500).send({ message: "Failed to update user" });
  }
});

// নির্দিষ্ট ইউজার ডিলিট করা
app.delete("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      res.status(400).send({ message: "Invalid user ID" });
      return;
    }
    const result = await users.deleteOne({ _id: new ObjectId(id) });
    res.send(result);
  } catch (error) {
    console.error("Error deleting user:", error);
    res.status(500).send({ message: "Failed to delete user" });
  }
});

app.get("/users/:id/premium", async (req, res) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      res.status(400).send({ message: "Invalid user ID", premium: false });
      return;
    }
    const query = { _id: new ObjectId(id) };
    const result = await users.findOne(query, { projection: { premium: 1 } });
    if (!result) {
      res.status(404).send({ message: "User not found", premium: false });
      return;
    }
    res.send({ _id: result._id, premium: Boolean(result.premium) });
  } catch (error) {
    console.error("Error checking premium status:", error);
    res.status(500).send({ message: "Failed to check premium status", premium: false });
  }
});

// ৪.Jobs CRUD APIs
/**
 * API ১: নতুন জব পোস্ট করা (Create Job)
 * কাজ: ফর্ম থেকে আসা নতুন জবের ডাটা MongoDB-র 'jobs' কালেকশনে সেভ করে।
 */
app.post("/jobs", async (req, res) => {
  try {
    const job = req.body;
    const result = await jobs.insertOne(job);
    res.send(result);
  } catch (error) {
    console.error("Error creating job:", error);
    res.status(500).send({ message: "Failed to create job" });
  }
});

/**
 * API ২: সব জব দেখা + ফিল্টারিং ও সার্চিং (Read All Jobs)
 * কাজ: ডেটাবেজ থেকে সব জব আনে, এবং টাইপ, ক্যাটাগরি, রিমোট ও সার্চ কুয়েরি থাকলে সে অনুযায়ী ফিল্টার করে রিটার্ন করে।
 */
app.get("/jobs", async (req, res) => {
  try {
    const query = {};

    // ক) Job Type ফিল্টার (Full-time, Part-time, ইত্যাদি)
    if (req.query.type) {
      query.type = req.query.type;
    }

    // খ) Work Mode / Remote ফিল্টার (বুলিয়ানে রূপান্তর করা হয়েছে)
    if (req.query.isRemote !== undefined) {
      query.isRemote = req.query.isRemote === "true";
    }

    // গ) Category ফিল্টার (Engineering & Tech, Design ইত্যাদি)
    if (req.query.category) {
      query.category = req.query.category;
    }

    // ঘ) Search ফিল্টার (Title, Company, Description বা Qualifications এ case-insensitive সার্চ)
    if (req.query.search) {
      query.$or = [
        { title: { $regex: req.query.search, $options: "i" } },
        { company: { $regex: req.query.search, $options: "i" } },
        { description: { $regex: req.query.search, $options: "i" } },
        { qualifications: { $regex: req.query.search, $options: "i" } },
      ];
    }

    const cursor = jobs.find(query);
    const result = await cursor.toArray();
    res.send(result);
  } catch (error) {
    console.error("Error fetching jobs:", error);
    res.status(500).send({ message: "Failed to fetch jobs" });
  }
});

/**
 * জবের সংখ্যা গণনা (Count Jobs by userId)
 */
app.get("/jobs/count", async (req, res) => {
  try {
    const query = {};
    if (req.query.userId) {
      query.userId = req.query.userId;
    }
    const result = await jobs.countDocuments(query);
    res.send({ count: result });
  } catch (error) {
    console.error("Error counting jobs:", error);
    res.status(500).send({ message: "Failed to count jobs" });
  }
});

/**
 * API ৩: নির্দিষ্ট একটি জবের তথ্য দেখা (Read Single Job)
 * কাজ: নির্দিষ্ট _id দিয়ে ডেটাবেজ থেকে সেই একটিমাত্র জবের তথ্য বের করে।
 */
app.get("/jobs/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const query = { _id: new ObjectId(id) };
    const result = await jobs.findOne(query);
    res.send(result);
  } catch (error) {
    console.error("Error fetching single job:", error);
    res.status(500).send({ message: "Failed to fetch job" });
  }
});

/**
 * API ৪: নির্দিষ্ট জবের তথ্য আপডেট করা (Update Job)
 * কাজ: নির্দিষ্ট _id এর জবের কোনো তথ্য পরিবর্তন/এডিট করতে চাইলে তা ডেটাবেজে আপডেট করে।
 */
app.patch("/jobs/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const updatedJob = req.body;
    const query = { _id: new ObjectId(id) };
    const update = {
      $set: updatedJob,
    };
    const result = await jobs.updateOne(query, update);
    res.send(result);
  } catch (error) {
    console.error("Error updating job:", error);
    res.status(500).send({ message: "Failed to update job" });
  }
});

/**
 * API ৫: নির্দিষ্ট জব ডিলিট করা (Delete Job)
 * কাজ: নির্দিষ্ট _id অনুযায়ী ডেটাবেজ থেকে সেই জবটি স্থায়ীভাবে মুছে ফেলে।
 */
app.delete("/jobs/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const query = { _id: new ObjectId(id) };
    const result = await jobs.deleteOne(query);
    res.send(result);
  } catch (error) {
    console.error("Error deleting job:", error);
    res.status(500).send({ message: "Failed to delete job" });
  }
});

// Application related Api
/**
 * API ৬: নতুন আবেদন সাবমিট করা (Create Application)
 * কাজ: "Apply Now" বাটনে ক্লিক করলে আবেদনের ডাটা 'applications' কালেকশনে সেভ করে।
 */
app.get("/applications", async (req, res) => {
  try {
    const query = {};
    const userId = req.query.userId || req.query.applicationId;
    if (userId) {
      query.userId = userId;
    }
    if(req.query.jobId) {
      query.jobId = req.query.jobId;
    }
    const cursor = applications.find(query);
    const result = await cursor.toArray();
    res.send(result);
  } catch (error) {
    console.error("Error fetching applications:", error);
    res.status(500).send({ message: "Failed to fetch applications" });
  }
});

app.get("/applications/count", async (req, res) => {
  try {
    const query = {};
    const userId = req.query.userId || req.query.applicationId;
    if (userId) {
      query.userId = userId;
    }
    const result = await applications.countDocuments(query);
    res.send({ count: result });
  } catch (error) {
    console.error("Error counting applications:", error);
    res.status(500).send({ message: "Failed to count applications" });
  }
});

app.post("/applications", async (req, res) => {
  try {
    const application = req.body;
    const result = await applications.insertOne(application);
    res.send(result);
  } catch (error) {
    console.error("Error submitting application:", error);
    res.status(500).send({ message: "Failed to submit application" });
  }
});

// Payments related Api
app.post("/payments.checkout-verify", async (req, res) => {
  try {
    const { sessionId } = req.body;
    if (!sessionId) {
      res.send({ success: false, message: "Session ID is required" });
      return;
    }
    const {
      status,
      payment_status,
      customer_email,
      metadata,
      payment_intent,
      amount_total,
    } = await stripe.checkout.sessions.retrieve(sessionId);

    // 1. is used new session
    // 2. check is the session id for the currently logged in user
    // 3. insert sessionId into the payment Collection
    // 4. update user information as premium user
    if (status === "complete" && payment_status === "paid") {
      const sessionQuery = { sessionId };
      const existingSession = await payments.findOne(sessionQuery);
      if (existingSession) {
        res.send({ success: false, message: "Payment  already verified" });
        return;
      }
      const payment = {
        sessionId,
        status,
        payment_status,
        customer_email,
        userId: metadata?.userId,
        role: metadata?.role || "seeker",
        amount: amount_total ? amount_total / 100 : null,
        payment_date: new Date(),
        payment_intent,
      };
      const result = await payments.insertOne(payment);

      // update the user table
      let updateResult = null;
      if (metadata?.userId && ObjectId.isValid(metadata.userId)) {
        const query = { _id: new ObjectId(metadata.userId) };
        const updatedDoc = {
          $set: {
            premium: true,
          },
        };
        updateResult = await users.updateOne(query, updatedDoc);
      }

      res.send({
        success: true,
        message: "Payment verified successfully",
        result,
        updateResult,
      });
      return;
    }

    res.send({ success: false, message: "Payment verification failed" });
  } catch (error) {
    console.error("Error verifying checkout:", error);
    res.status(500).send({
      success: false,
      message: "Failed to verify payment",
    });
  }
});

app.listen(PORT, () => {
  console.log(`Hireloop server listening on port ${PORT}`);
});
