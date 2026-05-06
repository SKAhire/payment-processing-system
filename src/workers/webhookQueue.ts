import { Queue } from "bullmq";
import { getRedisClient } from "../db/redis";
import { WebhookJobData } from "../types";

class WebhookQueue {
  private queue: Queue<WebhookJobData>;

  constructor() {
    this.queue = new Queue<WebhookJobData>("webhook-processing", {
      connection: getRedisClient().options,
    });
  }

  async addWebhookJob(data: WebhookJobData) {
    return this.queue.add("webhook", data, {
      attempts: 3,
    });
  }

  async close() {
    return this.queue.close();
  }
}

const webhookQueue = new WebhookQueue();

export { webhookQueue };