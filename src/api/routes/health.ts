import { Router } from "express";
import { checkHealth } from "../controllers/health";

const router = Router();

// GET /health
router.get("/", checkHealth);

export default router;