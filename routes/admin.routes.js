import { Router } from "express";
import {
  createAdminUser,
  getCurrentAdmin,
  loginWithGoogle,
  setInternalPassword,
  clearInternalPassword,
  verifyInternalPassword,
  listAdminUsers,
  loginAdmin,
  logoutAdmin,
  sendTestAlert,
  updateAdminUser
} from "../controllers/admin.controller.js";
import { googleOAuthStatus } from "../controllers/google-auth.controller.js";
import {
  createCampaignEvent,
  createCampaignLead,
  createInquiryEvent,
  exportAdminInquiries,
  getAdminInquiry,
  getCampaignLead,
  listAdminFollowups,
  listAdminAssignees,
  listAdminInquiries,
  listCampaignLeads,
  updateAdminInquiry,
  updateCampaignLead
} from "../controllers/admin-crm.controller.js";
import {
  getAnalyticsCampaigns,
  getAnalyticsLocations,
  getAnalyticsServices,
  getAnalyticsSite,
  getAnalyticsSources,
  getAnalyticsSummary,
  getAnalyticsTimeseries,
  exportAnalyticsCsv
} from "../controllers/analytics.controller.js";
import {
  requireAdminMutationHeader,
  requireAuth,
  requireRole
} from "../middleware/auth.js";
import { adminLoginLimiter } from "../middleware/rateLimit.js";
import {
  adminLoginSchema,
  googleLoginSchema,
  internalPasswordSchema,
  adminInquiryIdSchema,
  adminUserIdSchema,
  campaignEventSchema,
  campaignLeadIdSchema,
  campaignListQuerySchema,
  createCampaignLeadSchema,
  createAdminUserSchema,
  followupQuerySchema,
  inquiryEventSchema,
  inquiryListQuerySchema,
  updateAdminUserSchema,
  updateCampaignLeadSchema,
  updateInquirySchema,
  validate
} from "../middleware/validation.js";

const router = Router();

router.get("/google/status", googleOAuthStatus);

router.post(
  "/login",
  adminLoginLimiter,
  requireAdminMutationHeader,
  validate(adminLoginSchema),
  loginAdmin
);
router.post("/google", requireAdminMutationHeader, validate(googleLoginSchema), loginWithGoogle);
router.post("/logout", requireAuth, requireAdminMutationHeader, logoutAdmin);
router.get("/me", requireAuth, getCurrentAdmin);
router.post("/internal-password", requireAuth, requireAdminMutationHeader, validate(internalPasswordSchema), setInternalPassword);
router.delete("/internal-password", requireAuth, requireAdminMutationHeader, clearInternalPassword);
router.post("/internal-password/verify", requireAuth, requireAdminMutationHeader, validate(internalPasswordSchema), verifyInternalPassword);
router.post("/test-alert", requireAuth, requireRole("admin"), requireAdminMutationHeader, sendTestAlert);

router.get(
  "/inquiries",
  requireAuth,
  requireRole("admin", "staff"),
  validate(inquiryListQuerySchema, "query"),
  listAdminInquiries
);
router.get(
  "/inquiries/export",
  requireAuth,
  requireRole("admin"),
  validate(inquiryListQuerySchema, "query"),
  exportAdminInquiries
);
router.get(
  "/followups",
  requireAuth,
  requireRole("admin", "staff"),
  validate(followupQuerySchema, "query"),
  listAdminFollowups
);
router.get(
  "/assignees",
  requireAuth,
  requireRole("admin", "staff"),
  listAdminAssignees
);
router.get(
  "/inquiries/:id",
  requireAuth,
  requireRole("admin", "staff"),
  validate(adminInquiryIdSchema, "params"),
  getAdminInquiry
);
router.patch(
  "/inquiries/:id",
  requireAuth,
  requireRole("admin", "staff"),
  requireAdminMutationHeader,
  validate(adminInquiryIdSchema, "params"),
  validate(updateInquirySchema),
  updateAdminInquiry
);
router.post(
  "/inquiries/:id/events",
  requireAuth,
  requireRole("admin", "staff"),
  requireAdminMutationHeader,
  validate(adminInquiryIdSchema, "params"),
  validate(inquiryEventSchema),
  createInquiryEvent
);

router.post(
  "/campaign-leads",
  requireAuth,
  requireRole("admin", "staff"),
  requireAdminMutationHeader,
  validate(createCampaignLeadSchema),
  createCampaignLead
);
router.get(
  "/campaign-leads",
  requireAuth,
  requireRole("admin", "staff"),
  validate(campaignListQuerySchema, "query"),
  listCampaignLeads
);
router.get(
  "/campaign-leads/:id",
  requireAuth,
  requireRole("admin", "staff"),
  validate(campaignLeadIdSchema, "params"),
  getCampaignLead
);
router.patch(
  "/campaign-leads/:id",
  requireAuth,
  requireRole("admin", "staff"),
  requireAdminMutationHeader,
  validate(campaignLeadIdSchema, "params"),
  validate(updateCampaignLeadSchema),
  updateCampaignLead
);
router.post(
  "/campaign-leads/:id/events",
  requireAuth,
  requireRole("admin", "staff"),
  requireAdminMutationHeader,
  validate(campaignLeadIdSchema, "params"),
  validate(campaignEventSchema),
  createCampaignEvent
);

router.get("/analytics/summary", requireAuth, requireRole("admin", "staff"), getAnalyticsSummary);
router.get("/analytics/timeseries", requireAuth, requireRole("admin", "staff"), getAnalyticsTimeseries);
router.get("/analytics/services", requireAuth, requireRole("admin", "staff"), getAnalyticsServices);
router.get("/analytics/sources", requireAuth, requireRole("admin", "staff"), getAnalyticsSources);
router.get("/analytics/campaigns", requireAuth, requireRole("admin", "staff"), getAnalyticsCampaigns);
router.get("/analytics/locations", requireAuth, requireRole("admin", "staff"), getAnalyticsLocations);
router.get("/analytics/site", requireAuth, requireRole("admin", "staff"), getAnalyticsSite);
router.get("/analytics/export", requireAuth, requireRole("admin"), exportAnalyticsCsv);

router.get("/users", requireAuth, requireRole("admin"), listAdminUsers);
router.post(
  "/users",
  requireAuth,
  requireRole("admin"),
  requireAdminMutationHeader,
  validate(createAdminUserSchema),
  createAdminUser
);
router.patch(
  "/users/:id",
  requireAuth,
  requireRole("admin"),
  requireAdminMutationHeader,
  validate(adminUserIdSchema, "params"),
  validate(updateAdminUserSchema),
  updateAdminUser
);

export default router;
