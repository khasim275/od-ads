import { Router } from "express";
import {
  createInquiry,
  createShowcaseSubmission
} from "../controllers/inquiry.controller.js";
import {
  inquiryLimiter,
  showcaseSubmissionLimiter
} from "../middleware/rateLimit.js";
import { validate, inquirySchema, showcaseSubmissionSchema } from "../middleware/validation.js";

const router = Router();

function ignoreInquirySpam(req, res, next) {
  const honeypot = req.body?.website_url;
  const startedAt = Number(req.body?.form_started_at);
  const filledHoneypot = typeof honeypot === "string" && honeypot.trim().length > 0;
  const submittedTooQuickly = Number.isFinite(startedAt) && Date.now() - startedAt < 2_000;

  if (filledHoneypot || submittedTooQuickly) {
    return res.status(200).json({ ok: true });
  }
  return next();
}

router.post("/inquiry", inquiryLimiter, ignoreInquirySpam, validate(inquirySchema), createInquiry);
router.post("/leads", inquiryLimiter, ignoreInquirySpam, validate(inquirySchema), createInquiry);
router.post(
  "/showcase-submission",
  showcaseSubmissionLimiter,
  validate(showcaseSubmissionSchema),
  createShowcaseSubmission
);

export default router;
