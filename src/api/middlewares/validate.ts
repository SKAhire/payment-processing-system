import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { ValidationError } from "../../utils/errors";

export const createPaymentSchema = z.object({
  amount: z.number().int().positive(),
  currency: z.string().length(3).transform((s) => s.toUpperCase()),
  metadata: z.record(z.string(), z.string()).optional().default({}),
});

export function validateMiddleware(schema: z.ZodSchema) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      throw new ValidationError(
        result.error.issues.map((err) => ({
          field: err.path.join("."),
          message: err.message,
          value: err.code,
        }))
      );
    }

    req.body = result.data;
    next();
  };
}