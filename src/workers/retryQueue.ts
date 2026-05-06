import { Queue } from "bullmq";
import { getRedisClient } from "../db/redis";
import { RetryJobData } from "../types";

class RetryQueue {
  private queue: Queue<RetryJobData>;

  constructor() {
    this.queue = new Queue<RetryJobData>("payment-retries", {
      connection: getRedisClient().options,
    });
  }

  async addRetryJob(
    paymentId: string,
    attempt: number,
    delayMs: number,
  ) {
    const jobId = `retry-${paymentId}-${attempt}`;
    return this.queue.add(
      "retry",
      { paymentId, attempt },
      {
        jobId,
        delay: delayMs,
        attempts: 1,
      },
    );
  }

  async close() {
    return this.queue.close();
  }
}

const retryQueue = new RetryQueue();

export { retryQueue };