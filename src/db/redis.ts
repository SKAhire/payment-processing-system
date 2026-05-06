import IORedis from "ioredis";
import config from "../config";
import logger from "../utils/logger";

let redisClient: IORedis | null = null;

function getRedisClient(): IORedis {
  if (!redisClient) {
    redisClient = new IORedis({
      host: config.redis.host,
      port: config.redis.port,
      password: config.redis.password,
      maxRetriesPerRequest: null,
    });

    redisClient.on("error", (err) => {
      logger.error("Redis connection error", { error: err.message });
      // Do not crash the app on Redis errors
    });

    logger.info("Redis client initialized");
  }

  return redisClient;
}

async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
    logger.info("Redis client closed");
  }
}

export { getRedisClient, closeRedis };
