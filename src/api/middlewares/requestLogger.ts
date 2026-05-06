import { Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";
import { createRequestLogger } from "../../utils/logger";

export function requestLoggerMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const requestId = randomUUID();
  res.locals.requestId = requestId;

  const log = createRequestLogger(requestId);
  const startTime = process.hrtime.bigint();

  log.debug("Incoming request", {
    method: req.method,
    path: req.path,
    ip: req.ip,
  });

  res.on("finish", () => {
    const endTime = process.hrtime.bigint();
    const durationMs = Number(endTime - startTime) / 1_000_000;

    log.info("Request completed", {
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    });
  });

  next();
}