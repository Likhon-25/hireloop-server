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

// Root / Health Check API
// কাজ: সার্ভার চালু আছে কি না তা টেস্ট করার জন্য
app.get("/", (req, res) => {
  res.send("Hireloop is running");
});

// ৪. জবস সম্পর্কিত API (Jobs CRUD APIs)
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

  const { sessionId } = req.body;
  if(!sessionId){
    res.send({ success: false, message: "Session ID is required" });
    return;
  }
  const { status, payment_status, customer_email, metadata, payment_intent } =
    await stripe.checkout.sessions.retrieve(sessionId);

  // 1. si used new session
  // 2. check is the session id for the currently looged in user
  // 3. insert sessionId into the payment Collection
  // 4. update user information as premium user
  if (status === "complete" && payment_status === "paid") {
    const payment = {
      sessionId,
      status,
      payment_status,
      customer_email,
      userId: metadata.userId,
      payment_date: new Date(),
      payment_intent,
    };
    const result = await payments.insertOne(payment);

    // update the user table
    const query = { _id: new ObjectId(metadata.userId) };

    const updatedDoc = {
      $set: {
        premium: true,
      },
    };
    const updateResult = await users.updateOne(query, updatedDoc);
    res.send({sucess: true, message: "Payment verified successfully", result, updateResult});
    return;
  }
  // const session = await stripe.checkout.sessions.retrieve(sessionId);
  res.send({ success: false, message: "Payment verification failed" });
  return;
});

app.listen(PORT, () => {
  console.log(`Hireloop server listening on port ${PORT}`);
});
