import { Router } from "express";
import express from "express";
import { handleGatewayWebhook } from "../controllers/webhooks";

const router = Router();

// POST /webhooks/gateway
router.post("/gateway", express.raw({ type: "application/json" }), handleGatewayWebhook);

export default router;