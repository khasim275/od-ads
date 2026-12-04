import { Router } from "express";
import { createAnalyticsEvent } from "../controllers/analytics.controller.js";
import { analyticsEventLimiter } from "../middleware/rateLimit.js";
import { analyticsEventSchema, validate } from "../middleware/validation.js";

const router = Router();

router.post("/event", analyticsEventLimiter, validate(analyticsEventSchema), createAnalyticsEvent);

export default router;
