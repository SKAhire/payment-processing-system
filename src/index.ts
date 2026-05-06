import config from "./config";
import { createApp } from "./api";
import { runMigrations } from "./db/migrate";
import { closePool } from "./db/pool";
import { closeRedis } from "./db/redis";
import { startRetryWorker, stopRetryWorker } from "./workers/retryWorker";
import { startStaleLockWorker, stopStaleLockWorker } from "./workers/staleLockWorker";
import { startWebhookWorker, stopWebhookWorker } from "./workers/webhookWorker";
import { retryQueue } from "./workers/retryQueue";
import logger from "./utils/logger";

async function startServer() {
  // 1. Run migrations
  await runMigrations();

  // 2. Create app
  const app = createApp();

  // 3. Start server
  const server = app.listen(config.port);

  // 4. Start workers
  await startRetryWorker();
  startStaleLockWorker();
  await startWebhookWorker();

  // 5. Log startup
  logger.info("Server started", { port: config.port, env: config.env });

  // Graceful shutdown
  const shutdown = async () => {
    logger.info("Shutting down gracefully");

    server.close();
    await stopRetryWorker();
    stopStaleLockWorker();
    await stopWebhookWorker();
    await retryQueue.close();
    await closePool();
    await closeRedis();

    process.exit(0);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  // Force exit after 10 seconds
//   setTimeout(() => process.exit(1), 10000).unref();
}

// Handle process-level errors
process.on("uncaughtException", (err) => {
  logger.error("Uncaught exception", { error: err.message, stack: err.stack });
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled rejection", { reason });
  process.exit(1);
});

startServer().catch((err) => {
  logger.error("Failed to start server", { error: err.message, stack: err.stack });
  process.exit(1);
});