import express from "express";
import paymentsRouter from "./routes/payments";
import webhooksRouter from "./routes/webhooks";
import healthRouter from "./routes/health";
import { requestLoggerMiddleware } from "./middlewares/requestLogger";
import { errorHandler } from "./middlewares/errorHandler";

export function createApp(): express.Application {
  const app = express();

  app.use("/webhooks", express.raw({ type: "application/json" }));

  app.use(express.json());

  app.use(requestLoggerMiddleware);

  app.use("/api/v1", paymentsRouter);
  app.use("/webhooks", webhooksRouter);
  app.use("/health", healthRouter);

  app.use(errorHandler);

  return app;
}