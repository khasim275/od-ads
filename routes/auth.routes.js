import { Router } from "express";
import {
  createInvite,
  firstTimeSetup,
  invitePreview,
  listInvites,
  resendInvite,
  revokeInvite,
  signup
} from "../controllers/auth.controller.js";
import { requireAdminMutationHeader, requireAuth, requireRole } from "../middleware/auth.js";
import { adminSetupLimiter, adminSignupLimiter } from "../middleware/rateLimit.js";
import {
  createInviteSchema,
  inviteIdSchema,
  invitePreviewSchema,
  setupSchema,
  signupSchema,
  validate
} from "../middleware/validation.js";

const router = Router();

router.get("/invite-preview", validate(invitePreviewSchema, "query"), invitePreview);
router.post("/setup", adminSetupLimiter, requireAdminMutationHeader, validate(setupSchema), firstTimeSetup);
router.post("/signup", adminSignupLimiter, requireAdminMutationHeader, validate(signupSchema), signup);

router.get("/invites", requireAuth, requireRole("admin"), listInvites);
router.post("/invites", requireAuth, requireRole("admin"), requireAdminMutationHeader, validate(createInviteSchema), createInvite);
router.post("/invites/:id/resend", requireAuth, requireRole("admin"), requireAdminMutationHeader, validate(inviteIdSchema, "params"), resendInvite);
router.delete("/invites/:id", requireAuth, requireRole("admin"), requireAdminMutationHeader, validate(inviteIdSchema, "params"), revokeInvite);

export default router;
