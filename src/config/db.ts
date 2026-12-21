import mongoose from "mongoose";
import { env } from "./env.js";

const globalForMongoose = globalThis as typeof globalThis & {
  __ecoCycleMongoosePromise?: Promise<typeof mongoose>;
};

export async function connectDB(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (!globalForMongoose.__ecoCycleMongoosePromise) {
    globalForMongoose.__ecoCycleMongoosePromise = mongoose
      .connect(env.MONGODB_URI, {
        dbName: "eco-cycle",
        bufferCommands: false,
      })
      .then((conn) => {
        console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
        return conn;
      })
      .catch((error) => {
        globalForMongoose.__ecoCycleMongoosePromise = undefined;
        throw error;
      });
  }

  return globalForMongoose.__ecoCycleMongoosePromise;
}
