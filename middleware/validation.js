import { z } from "zod";
import { passwordError } from "../utils/password.js";

const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/g;

function cleanString(value) {
  return z.string().transform((text) => text.replace(CONTROL_CHARACTERS, "").trim());
}

function optionalCleanString(maxLength) {
  return cleanString()
    .pipe(z.string().max(maxLength, `Must be ${maxLength} characters or fewer.`))
    .optional();
}

function isValidPhone(phone) {
  if (!phone) return true;
  const digitCount = phone.replace(/\D/g, "").length;
  return /^\+?[\d -]+$/.test(phone) && digitCount >= 7 && digitCount <= 15;
}

const inquirySources = [
  "website_form",
  "showcase_booking",
  "google",
  "whatsapp",
  "direct_call",
  "referral",
  "other"
];
const inquiryStatuses = ["new", "contacted", "quoted", "won", "closed"];
const campaignStatuses = ["new", "planned", "active", "completed", "cancelled", "lost"];
const inquiryEventTypes = [
  "call_made",
  "whatsapp_sent",
  "meeting_scheduled",
  "quotation_sent",
  "customer_interested",
  "customer_not_interested",
  "note"
];
const campaignEventTypes = [
  "call_made",
  "whatsapp_sent",
  "meeting_scheduled",
  "quotation_sent",
  "customer_interested",
  "campaign_started",
  "campaign_completed",
  "campaign_auto_stopped",
  "campaign_renewed",
  "payment_recorded",
  "customer_not_interested",
  "note"
];
const dateOnly = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date.")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Enter a valid date.");
const dateTimeIso = z.string()
  .min(10)
  .max(40)
  .refine((value) => Number.isFinite(Date.parse(value)), "Enter a valid date and time.");
const nullableCleanString = (maxLength) => z.union([
  optionalCleanString(maxLength),
  z.null()
]);
const nullableId = z.union([
  z.number().int().positive("ID must be a positive integer."),
  z.null()
]);

export const inquirySchema = z.object({
  submission_id: z.string().uuid().optional(),
  name: cleanString().pipe(z.string().min(2, "Name must be at least 2 characters.").max(100)),
  business: cleanString().pipe(z.string().min(2, "Business name must be at least 2 characters.").max(120)),
  email: cleanString()
    .transform((email) => email.toLowerCase())
    .pipe(z.string().email("Enter a valid email address.").max(150)),
  phone: optionalCleanString(30).refine(isValidPhone, "Enter a valid phone number."),
  service: z.enum([
    "Mobile vehicle advertising",
    "Roadside / outdoor advertising",
    "Campaign consultation",
    "Not sure yet"
  ]),
  message: optionalCleanString(2000),
  source: z.enum(inquirySources).default("website_form"),
  referrer: optionalCleanString(2000),
  website_url: optionalCleanString(500),
  form_started_at: z.coerce.number().int().positive()
});

export const showcaseSubmissionSchema = z.object({
  business_name: optionalCleanString(120),
  headline: optionalCleanString(150),
  offer_text: optionalCleanString(200),
  phone_number: optionalCleanString(30),
  brand_color: cleanString().pipe(z.string().regex(/^#[\da-f]{6}$/i, "Enter a valid hex color.")),
  ad_format: z.enum(["auto", "cycle", "roadside"])
});

export const analyticsEventSchema = z.object({
  page_path: cleanString()
    .pipe(z.string().min(1).max(255))
    .refine(
      (pagePath) => pagePath.startsWith("/") && !pagePath.includes("?") && !pagePath.includes("#"),
      "Page path must not contain a query string or fragment."
    ),
  event_type: z.enum([
    "page_view",
    "cta_click",
    "showcase_booking_click",
    "form_submit_success",
    "phone_click",
    "whatsapp_click",
    "email_click"
  ]),
  referrer: optionalCleanString(2000)
});

export const adminLoginSchema = z.object({
  email: cleanString()
    .transform((email) => email.toLowerCase())
    .pipe(z.string().email("Enter a valid email address.").max(150)),
  password: z.string()
    .min(1, "Password is required.")
    .max(72, "Password must be 72 bytes or fewer.")
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72, "Password must be 72 bytes or fewer.")
});

export const googleLoginSchema = z.object({
  id_token: z.string().min(20).max(5000),
  test_email: z.string().email().max(150).optional(),
  test_subject: z.string().min(3).max(200).optional(),
  test_name: z.string().min(2).max(100).optional()
});

export const internalPasswordSchema = z.object({
  password: z.string().min(10).max(128)
});

const signupPassword = z.string()
  .min(10, "Password must be at least 10 characters.")
  .max(72, "Password must be 72 bytes or fewer.")
  .refine((password) => Buffer.byteLength(password, "utf8") <= 72, "Password must be 72 bytes or fewer.")
  .superRefine((password, context) => {
    const error = passwordError(password);
    if (error) context.addIssue({ code: "custom", message: error });
  });

export const setupSchema = z.object({
  name: cleanString().pipe(z.string().min(2, "Full name must be at least 2 characters.").max(100)),
  email: cleanString().transform((email) => email.toLowerCase()).pipe(z.string().email("Enter a valid email address.").max(150)),
  password: signupPassword,
  confirm_password: z.string()
}).refine((values) => values.password === values.confirm_password, {
  message: "Passwords do not match.", path: ["confirm_password"]
});

export const signupSchema = z.object({
  token: z.string().min(40).max(1000),
  name: cleanString().pipe(z.string().min(2, "Full name must be at least 2 characters.").max(100)),
  password: signupPassword,
  confirm_password: z.string()
}).refine((values) => values.password === values.confirm_password, {
  message: "Passwords do not match.", path: ["confirm_password"]
});

export const invitePreviewSchema = z.object({ token: z.string().min(40).max(1000) });

export const createInviteSchema = z.object({
  email: cleanString().transform((email) => email.toLowerCase()).pipe(z.string().email("Enter a valid email address.").max(150)),
  role: z.enum(["admin", "staff"])
});

export const inviteIdSchema = z.object({ id: z.coerce.number().int().positive() });

export const createAdminUserSchema = z.object({
  email: cleanString()
    .transform((email) => email.toLowerCase())
    .pipe(z.string().email("Enter a valid email address.").max(150)),
  name: cleanString().pipe(z.string().min(2, "Name must be at least 2 characters.").max(100)),
  password: z.string()
    .min(12, "Password must be at least 12 characters.")
    .max(72, "Password must be 72 bytes or fewer.")
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72, "Password must be 72 bytes or fewer."),
  role: z.enum(["admin", "staff"]).default("staff")
});

export const updateAdminUserSchema = z.object({
  is_active: z.boolean().optional(),
  password: z.string()
    .min(12, "Password must be at least 12 characters.")
    .max(72, "Password must be 72 bytes or fewer.")
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72, "Password must be 72 bytes or fewer.")
    .optional()
}).refine(
  (update) => update.is_active !== undefined || update.password !== undefined,
  "Provide a new password or account status."
);

export const adminUserIdSchema = z.object({
  id: z.coerce.number().int().positive("User ID must be a positive integer.")
});

export const inquiryListQuerySchema = z.object({
  status: z.enum(inquiryStatuses).optional(),
  source: z.enum(inquirySources).optional(),
  q: optionalCleanString(150).refine((value) => value === undefined || value.length > 0, "Search cannot be empty."),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.enum(["created_at", "updated_at", "last_activity_at", "name", "business"]).default("created_at"),
  direction: z.enum(["asc", "desc"]).default("desc")
}).refine(
  (filters) => !filters.from || !filters.to || filters.from <= filters.to,
  { message: "The start date must be on or before the end date.", path: ["from"] }
);

export const adminInquiryIdSchema = z.object({
  id: z.coerce.number().int().positive("Inquiry ID must be a positive integer.")
});

export const updateInquirySchema = z.object({
  status: z.enum(inquiryStatuses).optional(),
  source: z.enum(inquirySources).optional(),
  assigned_to: nullableId.optional(),
  notes: optionalCleanString(2000)
}).refine(
  (update) => Object.keys(update).length > 0,
  "Provide at least one inquiry field to update."
);

export const inquiryEventSchema = z.object({
  event_type: z.enum(inquiryEventTypes),
  event_note: optionalCleanString(2000)
});

export const followupQuerySchema = z.object({
  q: optionalCleanString(150).refine((value) => value === undefined || value.length > 0, "Search cannot be empty.")
});

export const createCampaignLeadSchema = z.object({
  inquiry_id: nullableId.optional(),
  business_name: cleanString().pipe(z.string().min(2).max(120)).optional(),
  campaign_type: nullableCleanString(100),
  location: nullableCleanString(150),
  budget: nullableCleanString(50),
  final_amount: z.number().nonnegative().nullable().optional(),
  cost_amount: z.number().nonnegative().nullable().optional(),
  paid_amount: z.number().nonnegative().optional().default(0),
  start_date: dateOnly.nullable().optional(),
  end_date: dateOnly.nullable().optional(),
  end_at: dateTimeIso.nullable().optional(),
  auto_stop: z.boolean().optional().default(true),
  status: z.enum(campaignStatuses).default("new"),
  notes: nullableCleanString(4000),
  assigned_to: nullableId.optional(),
  mark_inquiry_won: z.boolean().default(false)
}).refine(
  (campaign) => campaign.inquiry_id != null || Boolean(campaign.business_name),
  { message: "A business name is required when the campaign is not linked to an inquiry.", path: ["business_name"] }
).refine(
  (campaign) => !campaign.mark_inquiry_won || campaign.inquiry_id != null,
  { message: "Only a campaign linked to an inquiry can mark it as won.", path: ["mark_inquiry_won"] }
).refine(
  (campaign) => !campaign.start_date || !campaign.end_date || campaign.end_date >= campaign.start_date,
  { message: "The end date must be on or after the start date.", path: ["end_date"] }
);

export const campaignListQuerySchema = z.object({
  status: z.enum(campaignStatuses).optional(),
  q: optionalCleanString(150).refine((value) => value === undefined || value.length > 0, "Search cannot be empty."),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.enum(["created_at", "updated_at", "start_date", "end_date", "business_name", "final_amount"]).default("created_at"),
  direction: z.enum(["asc", "desc"]).default("desc")
});

export const updateCampaignLeadSchema = z.object({
  business_name: cleanString().pipe(z.string().min(2).max(120)).optional(),
  campaign_type: nullableCleanString(100),
  location: nullableCleanString(150),
  budget: nullableCleanString(50),
  final_amount: z.number().nonnegative().nullable().optional(),
  cost_amount: z.number().nonnegative().nullable().optional(),
  paid_amount: z.number().nonnegative().optional(),
  start_date: dateOnly.nullable().optional(),
  end_date: dateOnly.nullable().optional(),
  end_at: dateTimeIso.nullable().optional(),
  auto_stop: z.boolean().optional(),
  ended_reason: z.enum(["manual", "time_expired", "cancelled"]).nullable().optional(),
  status: z.enum(campaignStatuses).optional(),
  notes: nullableCleanString(4000),
  assigned_to: nullableId.optional()
}).refine(
  (update) => Object.keys(update).length > 0,
  "Provide at least one campaign field to update."
).refine(
  (update) => update.start_date == null || update.end_date == null || update.end_date >= update.start_date,
  { message: "The end date must be on or after the start date.", path: ["end_date"] }
);

export const renewCampaignSchema = z.object({
  start_date: dateOnly,
  end_date: dateOnly,
  end_at: dateTimeIso.nullable().optional(),
  final_amount: z.number().nonnegative().nullable().optional(),
  cost_amount: z.number().nonnegative().nullable().optional(),
  auto_stop: z.boolean().optional().default(true),
  status: z.enum(["planned", "active"]).default("planned"),
  notes: nullableCleanString(4000)
}).refine(
  (campaign) => campaign.end_date >= campaign.start_date,
  { message: "The end date must be on or after the start date.", path: ["end_date"] }
);

export const campaignLeadIdSchema = z.object({
  id: z.coerce.number().int().positive("Campaign ID must be a positive integer.")
});

export const campaignPhotoParamsSchema = z.object({
  id: z.coerce.number().int().positive("Campaign ID must be a positive integer."),
  photoId: z.coerce.number().int().positive("Photo ID must be a positive integer.")
});

export const notificationIdSchema = z.object({
  id: z.coerce.number().int().positive("Notification ID must be a positive integer.")
});

export const campaignEventSchema = z.object({
  event_type: z.enum(campaignEventTypes),
  event_note: optionalCleanString(2000)
});

/**
 * Validates and sanitizes a request property using a Zod schema.
 * The parsed value is stored under req.validated[property].
 * @param {import("zod").ZodType} schema
 * @param {"body"|"query"|"params"} [property="body"]
 * @returns {import("express").RequestHandler}
 */
export function validate(schema, property = "body") {
  return (req, res, next) => {
    const result = schema.safeParse(req[property]);
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      return res.status(400).json({
        ok: false,
        error: firstIssue?.message || "Invalid request."
      });
    }

    req.validated = req.validated || {};
    req.validated[property] = result.data;
    return next();
  };
}
