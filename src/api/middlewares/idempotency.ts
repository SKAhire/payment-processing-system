import { Request, Response, NextFunction } from "express";

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function idempotencyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.method !== "POST" || !req.path.includes("/payments")) {
    return next();
  }

  const idempotencyKey = req.headers["idempotency-key"] as string;

  if (!idempotencyKey) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Idempotency-Key header is required",
      },
    });
    return;
  }

  if (!UUID_V4_REGEX.test(idempotencyKey)) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Idempotency-Key must be a valid UUID v4",
      },
    });
    return;
  }

  res.locals.idempotencyKey = idempotencyKey;
  next();
}