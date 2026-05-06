import { Request, Response, NextFunction } from "express";
import config from "../config";
import { AppError, ValidationError } from "../utils/errors";
import logger from "../utils/logger";

export function errorMiddleware(
  error: Error,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (error instanceof AppError) {
    logger.error("Application error", {
      code: error.code,
      statusCode: error.statusCode,
      message: error.message,
      path: req.path,
      method: req.method,
    });

     res.status(error.statusCode).json({
       error: {
         code: error.code,
         message: error.message,
         ...(error instanceof ValidationError ? { details: error.details } : {}),
       },
     });
    return;
  }

  logger.error("Unhandled error", {
    message: error.message,
    stack: error.stack,
    path: req.path,
    method: req.method,
  });

  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: config.isProduction ? "Internal server error" : error.message,
    },
  });
}
