import "dotenv/config";
import { MongoClient, type Db } from "mongodb";
import mongoose from "mongoose";

const getDbConfig = () => {
  const uri = process.env.DB_URI?.trim() || process.env.MONGODB_URI?.trim();
  const dbName = process.env.DB_NAME?.trim() || "bechedaw";
  return { uri, dbName };
};

let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;
let connectPromise: Promise<boolean> | null = null;

export const getMongoClient = (): MongoClient => {
  if (!mongoClient) {
    const { uri } = getDbConfig();
    if (!uri) {
      throw new Error(
        "DB_URI (or MONGODB_URI) is not set in environment variables.",
      );
    }
    mongoClient = new MongoClient(uri);
  }
  return mongoClient;
};

export const getMongoDb = (): Db => {
  if (!mongoDb) {
    const { dbName } = getDbConfig();
    mongoDb = getMongoClient().db(dbName);
  }
  return mongoDb;
};

export const connectDB = async (): Promise<boolean> => {
  if (mongoose.connection.readyState === 1) {
    return true;
  }
  if (connectPromise) {
    return connectPromise;
  }

  const { uri, dbName } = getDbConfig();

  if (!uri) {
    console.warn("DB_URI is not set. Skipping database connection.");
    return false;
  }

  connectPromise = (async () => {
    try {
      mongoose.set("strictQuery", true);

      const [conn] = await Promise.all([
        mongoose.connect(uri, { dbName }),
        getMongoClient().connect(),
      ]);

      console.log(
        `MongoDB connected: ${conn.connection.host} (db: ${dbName})`,
      );
      return true;
    } catch (error) {
      connectPromise = null;
      const message = error instanceof Error ? error.message : String(error);
      console.error("MongoDB connection error:", message);
      if (!process.env.VERCEL) {
        process.exit(1);
      }
      throw error;
    }
  })();

  return connectPromise;
};
