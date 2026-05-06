import { Request, Response } from "express";
import { pool } from "../../db/pool";
import { getRedisClient } from "../../db/redis";
import config from "../../config";

export const checkHealth = async (req: Request, res: Response): Promise<void> => {
  const timeout = 2000; // 2 seconds

  // Check DB
  let dbOk = false;
  try {
    const dbPromise = pool.query("SELECT 1");
    await Promise.race([
      dbPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), timeout)),
    ]);
    dbOk = true;
  } catch (err) {
    // dbOk remains false
  }

  // Check Redis
  let redisOk = false;
  try {
    const redisPromise = getRedisClient().ping();
    await Promise.race([
      redisPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), timeout)),
    ]);
    redisOk = true;
  } catch (err) {
    // redisOk remains false
  }

  if (dbOk && redisOk) {
    res.status(200).json({
      status: "ok",
      db: "ok",
      redis: "ok",
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    });
  } else {
    res.status(503).json({
      status: "degraded",
      db: dbOk ? "ok" : "error",
      redis: redisOk ? "ok" : "error",
      error: "One or more dependencies are unavailable",
    });
  }
};