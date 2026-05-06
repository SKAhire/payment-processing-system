import { Worker } from "bullmq";
import { hostname } from "os";
import config from "../config";
import { RetryJobData } from "../types";
import { paymentService } from "../services/paymentService";
import logger from "../utils/logger";

const workerId = `${hostname()}-${process.pid}`;

let worker: Worker<RetryJobData> | null = null;

export async function startRetryWorker(concurrency: number = 5): Promise<void> {
  if (worker) {
    throw new Error("Retry worker is already running");
  }

  worker = new Worker<RetryJobData>(
    "payment-retries",
    async (job) => {
      const { paymentId, attempt } = job.data;
      logger.info("Starting retry job", { paymentId, attempt, workerId });

      try {
        const result = await paymentService.processPayment(paymentId, workerId);
        logger.info("Retry job completed", { paymentId, attempt, status: result.status });
        return result;
      } catch (error) {
        logger.error("Retry job failed", { paymentId, attempt, error: (error as Error).message });
        // Do not re-throw; let BullMQ mark the job as failed
      }
    },
    {
      connection: {
        host: config.redis.host,
        port: config.redis.port,
        password: config.redis.password,
      },
      concurrency,
    },
  );

  worker.on("completed", (job) => {
    logger.info("Retry job completed event", { jobId: job!.id, paymentId: job!.data.paymentId, attempt: job!.data.attempt });
  });

  worker.on("failed", (job, err) => {
    logger.error("Retry job failed event", { jobId: job!.id, paymentId: job!.data.paymentId, attempt: job!.data.attempt, error: err.message });
  });

  worker.on("error", (err) => {
    logger.error("Retry worker error", { error: err.message });
  });

  logger.info("Retry worker started", { workerId, concurrency });
}

export async function stopRetryWorker(): Promise<void> {
  if (!worker) {
    throw new Error("Retry worker is not running");
  }

  await worker.close();
  worker = null;
  logger.info("Retry worker stopped", { workerId });
}