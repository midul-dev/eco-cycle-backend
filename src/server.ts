import { env } from "./config/env.js";
import { connectDB } from "./config/db.js";
import app from "./app.js";

async function startServer(): Promise<void> {
  try {
    await connectDB();
  } catch (error) {
    console.error("MongoDB connection error:", error);
    process.exit(1);
  }

  app.listen(env.PORT, () => {
    console.log(`Eco Cycle backend running on port ${env.PORT}`);
  });
}

void startServer();
