import { Router } from "express";
import { rateLimiterMiddleware } from "../middlewares/rateLimiter";
import { idempotencyMiddleware } from "../middlewares/idempotency";
import {
  validateMiddleware,
  createPaymentSchema,
} from "../middlewares/validate";
import {
  createPayment,
  getPayment,
  getPaymentEvents,
} from "../controllers/payments";

const router = Router();

// POST /api/v1/payments
router.post(
  "/payments",
  rateLimiterMiddleware,
  idempotencyMiddleware,
  validateMiddleware(createPaymentSchema),
  createPayment,
);

// GET /api/v1/payments/:id
router.get("/payments/:id", rateLimiterMiddleware, getPayment);

// GET /api/v1/payments/:id/events
router.get("/payments/:id/events", rateLimiterMiddleware, getPaymentEvents);

export default router;
