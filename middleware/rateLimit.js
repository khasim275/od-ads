import { rateLimit } from "express-rate-limit";

function createIpLimiter(limit, error) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler(_req, res) {
      res.status(429).json({ ok: false, error });
    }
  });
}

/** Limits inquiry submissions to five requests per client IP every 15 minutes. */
export const inquiryLimiter = createIpLimiter(
  5,
  "Too many inquiries. Please wait a moment and try again."
);

/** Limits showcase submissions to ten requests per client IP every 15 minutes. */
export const showcaseSubmissionLimiter = createIpLimiter(
  10,
  "Too many showcase requests. Please wait a moment and try again."
);

/** Limits analytics events to 120 requests per client IP every 15 minutes. */
export const analyticsEventLimiter = createIpLimiter(
  120,
  "Too many analytics events. Please try again later."
);

/** Limits admin login attempts to ten requests per client IP every 15 minutes. */
export const adminLoginLimiter = createIpLimiter(
  10,
  "Too many sign-in attempts. Please wait 15 minutes and try again."
);

/** Limits first-time setup attempts to five requests per client IP every 15 minutes. */
export const adminSetupLimiter = createIpLimiter(
  5,
  "Too many setup attempts. Please wait 15 minutes and try again."
);

/** Limits invite signup attempts to five requests per client IP every 15 minutes. */
export const adminSignupLimiter = createIpLimiter(
  5,
  "Too many signup attempts. Please wait 15 minutes and try again."
);
