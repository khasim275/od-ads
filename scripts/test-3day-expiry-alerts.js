import fs from "node:fs/promises";
import { buildCustomerExpiryAlert, sendCustomerExpiryAlert } from "../services/campaignCompletion.js";

if (String(process.env.NODE_ENV || "").toLowerCase() === "production") {
  throw new Error("Refusing to run expiry alert test with NODE_ENV=production.");
}
if (!String(process.env.DATABASE_URL || "").toLowerCase().includes("od_ads_test")) {
  throw new Error("Refusing to run expiry alert test unless DATABASE_URL targets od_ads_test.");
}

const originalFetch = globalThis.fetch;
const originalEnv = new Map([
  ["WHATSAPP_PROVIDER", process.env.WHATSAPP_PROVIDER],
  ["WHATSAPP_API_VERSION", process.env.WHATSAPP_API_VERSION],
  ["WHATSAPP_PHONE_NUMBER_ID", process.env.WHATSAPP_PHONE_NUMBER_ID],
  ["WHATSAPP_ACCESS_TOKEN", process.env.WHATSAPP_ACCESS_TOKEN],
  ["WHATSAPP_ADMIN_PHONE", process.env.WHATSAPP_ADMIN_PHONE],
  ["PUBLIC_BASE_URL", process.env.PUBLIC_BASE_URL]
]);

const campaign = {
  id: "TEST-3D-EXPIRY",
  business_name: "Synthetic campaign",
  phone_normalized: "9000000000"
};
let calls = 0;

try {
  const schedulerSource = await fs.readFile(new URL("../services/campaignScheduler.js", import.meta.url), "utf8");
  if (!schedulerSource.includes("expiry_alert_sent_at IS NULL") || !schedulerSource.includes("expiry_alert_sent_at = NOW()")) {
    throw new Error("Expiry idempotency gate is missing.");
  }

  process.env.WHATSAPP_PROVIDER = "meta";
  process.env.WHATSAPP_API_VERSION = "v21.0";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "test-phone-id";
  process.env.WHATSAPP_ACCESS_TOKEN = "test-token";
  process.env.WHATSAPP_ADMIN_PHONE = "917000000000";
  process.env.PUBLIC_BASE_URL = "https://od-ads.onrender.com";
  globalThis.fetch = async (_url, options) => {
    calls += 1;
    const body = JSON.parse(options.body);
    if (!body.text.body.includes("3-day campaign validity") || !body.text.body.includes("renewal")) {
      throw new Error("Customer expiry message content is missing.");
    }
    return { ok: true, status: 200 };
  };

  const message = buildCustomerExpiryAlert(campaign);
  if (!message.includes("renewal") || !message.includes("stop")) throw new Error("Renewal/stop message content is missing.");
  await sendCustomerExpiryAlert(campaign);
  if (calls !== 1) throw new Error("Configured customer alert did not send exactly once.");
  console.log("PASS: customer expiry message and renewal fallback");
  console.log("PASS: scheduler expiry idempotency gate");

  delete process.env.WHATSAPP_ACCESS_TOKEN;
  const fallback = await sendCustomerExpiryAlert(campaign);
  if (fallback.sent || fallback.reason !== "whatsapp_not_configured" || !fallback.whatsapp) throw new Error("Unconfigured WhatsApp fallback failed.");
  console.log("PASS: unconfigured WhatsApp skips safely with wa.me fallback");
  console.log("PASS: no live WhatsApp request made (fetch mocked)");
} finally {
  globalThis.fetch = originalFetch;
  for (const [key, value] of originalEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
