import { Request, Response, NextFunction } from "express";
import logger from "../utils/logger";
import { AppError } from "../utils/errors";

export function errorMiddleware(
  err: Error | AppError,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const isAppError = err instanceof AppError;
  const statusCode = isAppError ? err.statusCode : 500;
  const code = isAppError ? err.code : "INTERNAL_SERVER_ERROR";

  const errorResponse = {
    error: {
      code,
      message: err.message || "Internal server error",
      ...(isAppError && err.details ? { details: err.details } : {}),
    },
  };

  const logMeta = {
    statusCode,
    code,
    path: req.path,
    method: req.method,
  };

  if (statusCode >= 500) {
    logger.error(err.message, logMeta);
  } else if (statusCode >= 400) {
    logger.warn(err.message, logMeta);
  }

  res.status(statusCode).json(errorResponse);
}

export function asyncHandler<T extends (...args: any[]) => Promise<any>>(
  fn: T,
): (...args: Parameters<T>) => Promise<void> {
  return async (...args: Parameters<T>): Promise<void> => {
    try {
      await fn(...args);
    } catch (error) {
      args[2](error);
    }
  };
}
