import { Request, Response, NextFunction } from "express";
import { AppError, ValidationError } from "../../utils/errors";
import { createRequestLogger } from "../../utils/logger";

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const requestId = res.locals.requestId as string;
  const log = createRequestLogger(requestId);

  if (err instanceof AppError) {
    log.warn("Application error", {
      code: err.code,
      statusCode: err.statusCode,
      message: err.message,
    });

    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err instanceof ValidationError ? { details: err.details } : {}),
        requestId,
      },
    });
    return;
  }

  log.error("Unhandled error", {
    message: err.message,
    stack: err.stack,
  });

  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred",
      requestId,
    },
  });
}