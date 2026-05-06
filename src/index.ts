import express, { Request, Response, NextFunction } from "express";
import config from "./config";
import logger from "./utils/logger";
import { errorMiddleware } from "./middlewares/errorMiddleware";
import { rateLimitMiddleware } from "./middlewares/rateLimitMiddleware";

const app = express();

app.use(express.json());
app.use(rateLimitMiddleware);

app.get("/health", (req: Request, res: Response) => {
  res.json({
    status: "ok",
    service: "payment-processing-system",
    timestamp: new Date().toISOString(),
    environment: config.env,
    uptime: process.uptime(),
  });
});

app.use(errorMiddleware);

const server = app.listen(config.port, () => {
  logger.info(`Server started on port ${config.port}`, {
    env: config.env,
    port: config.port,
  });
});

process.on("SIGTERM", () => {
  logger.info("SIGTERM received, shutting down gracefully");
  server.close(() => {
    logger.info("HTTP server closed");
    process.exit(0);
  });
});

process.on("SIGINT", () => {
  logger.info("SIGINT received, shutting down gracefully");
  server.close(() => {
    logger.info("HTTP server closed");
    process.exit(0);
  });
});

export default app;
