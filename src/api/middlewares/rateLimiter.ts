import { Request, Response, NextFunction } from "express";
import { RateLimiterRedis } from "rate-limiter-flexible";
import { getRedisClient } from "../../db/redis";
import config from "../../config";

const rateLimiter = new RateLimiterRedis({
  storeClient: getRedisClient(),
  keyPrefix: "rl:payment-api",
  points: config.rateLimit.maxRequests,
  duration: config.rateLimit.windowMs / 1000,
});

export async function rateLimiterMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rlRes = await rateLimiter.consume(req.ip ?? "unknown");

    res.setHeader("X-RateLimit-Limit", config.rateLimit.maxRequests.toString());
    res.setHeader("X-RateLimit-Remaining", rlRes.remainingPoints.toString());
    res.setHeader("X-RateLimit-Reset", new Date(Date.now() + rlRes.msBeforeNext).toISOString());

    next();
  } catch (rlRes: any) {
    res.setHeader("X-RateLimit-Limit", config.rateLimit.maxRequests.toString());
    res.setHeader("X-RateLimit-Remaining", "0");
    res.setHeader("X-RateLimit-Reset", new Date(Date.now() + rlRes.msBeforeNext).toISOString());

    res.status(429).json({
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests",
        retryAfter: Math.ceil(rlRes.msBeforeNext / 1000),
      },
    });
  }
}