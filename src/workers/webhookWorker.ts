import { Worker } from "bullmq";
import { hostname } from "os";
import { getRedisClient } from "../db/redis";
import { WebhookJobData } from "../types";
import { webhookService } from "../services/webhookService";
import logger from "../utils/logger";

const workerId = `${hostname()}-${process.pid}`;

let worker: Worker<WebhookJobData> | null = null;

export async function startWebhookWorker(concurrency: number = 5): Promise<void> {
  if (worker) {
    throw new Error("Webhook worker is already running");
  }

  worker = new Worker<WebhookJobData>(
    "webhook-processing",
    async (job) => {
      const { webhookEventId, paymentId, gatewayEventId } = job.data;
      logger.info("Starting webhook job", { webhookEventId, paymentId, gatewayEventId, workerId });

      try {
        await webhookService.processWebhook(webhookEventId, paymentId, job.data.payload);
        logger.info("Webhook job completed", { webhookEventId, paymentId, gatewayEventId });
      } catch (error) {
        logger.error("Webhook job failed", { webhookEventId, paymentId, gatewayEventId, error: (error as Error).message });
        throw error; // Let BullMQ handle retries
      }
    },
    {
      connection: getRedisClient().options,
      concurrency,
    },
  );

  worker.on("completed", (job) => {
    logger.info("Webhook job completed event", { jobId: job!.id, webhookEventId: job!.data.webhookEventId, paymentId: job!.data.paymentId });
  });

  worker.on("failed", (job, err) => {
    logger.error("Webhook job failed event", { jobId: job!.id, webhookEventId: job!.data.webhookEventId, paymentId: job!.data.paymentId, error: err.message });
  });

  worker.on("error", (err) => {
    logger.error("Webhook worker error", { error: err.message });
  });

  logger.info("Webhook worker started", { workerId, concurrency });
}

export async function stopWebhookWorker(): Promise<void> {
  if (!worker) {
    throw new Error("Webhook worker is not running");
  }

  await worker.close();
  worker = null;
  logger.info("Webhook worker stopped", { workerId });
}