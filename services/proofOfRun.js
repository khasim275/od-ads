import { pool } from "../config/database.js";
import { sendWhatsApp } from "./alerts.js";
import { whatsappLink } from "./quotePublic.js";

const DEFAULT_REMINDER_DAYS = [3, 7];

export function parsePostExpiryReminderDays(value = process.env.POST_EXPIRY_REMINDER_DAYS) {
  const raw = String(value ?? "3,7");
  const values = raw.split(",")
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((day) => Number.isInteger(day) && day > 0 && day <= 365);
  const unique = [...new Set(values)].sort((a, b) => a - b);
  return unique.length ? unique : DEFAULT_REMINDER_DAYS;
}

function clean(value, fallback = "Not available") {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, 180) : fallback;
}

function dateLabel(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "Asia/Kolkata"
  }).format(date);
}

function publicRenewalLink(campaign) {
  const base = String(process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  return base ? `${base}/#contact` : whatsappLink(`OD ADS renewal for campaign ${campaign.id}`);
}

export function customerTypeLabel(campaign) {
  const type = String(campaign.campaign_type || campaign.service || "").toLowerCase();
  if (/(mobile|vehicle|auto|cycle)/.test(type)) return "mobile vehicle advertising campaign";
  if (/(roadside|outdoor|hoarding|billboard)/.test(type)) return "roadside/outdoor advertising campaign";
  if (/(consult|not sure|planning)/.test(type)) return "campaign consultation";
  return "advertising campaign";
}

export function customerExpiryCopy(campaign, offsetDays = null) {
  const type = customerTypeLabel(campaign);
  const prefix = offsetDays == null ? "Mee" : `OD ADS reminder +${offsetDays}d: mee`;
  if (type === "mobile vehicle advertising campaign") {
    return `${prefix} mobile vehicle advertising campaign validity expire ayindi. Vehicle campaign continue cheyalante ventane renewal chesukondi; lekapote display service stop & cancel avtundi.`;
  }
  if (type === "roadside/outdoor advertising campaign") {
    return `${prefix} roadside/outdoor advertising campaign validity expire ayindi. Hoarding/display continue cheyalante ventane renewal chesukondi; lekapote advertising service stop & cancel avtundi.`;
  }
  if (type === "campaign consultation") {
    return `${prefix} campaign consultation follow-up pending ga undi. Campaign continue cheyalante mee requirements confirm chesi renewal/next step ventane complete chesukondi.`;
  }
  return `${prefix} validity expire ayindi. Campaign continue cheyalante ventane renewal chesukondi; lekapote campaign/service stop & cancel avtundi.`;
}

export async function loadProofOfRunSummary(campaignId, db = pool) {
  const result = await db.query(
    `SELECT c.id, c.business_name, c.campaign_type, c.location, c.start_date, c.end_date, c.end_at,
            c.phone_normalized, c.public_token,
            q.quote_no,
            COUNT(DISTINCT p.id)::int AS proof_photo_count,
            COALESCE(
              json_agg(DISTINCT jsonb_build_object('name', al.name, 'route_tags', al.route_tags))
              FILTER (WHERE al.id IS NOT NULL), '[]'::json
            ) AS locations
       FROM campaign_leads c
       LEFT JOIN quotes q ON q.campaign_lead_id = c.id AND q.deleted_at IS NULL
       LEFT JOIN quote_line_items li ON li.quote_id = q.id
       LEFT JOIN ad_locations al ON al.id = li.ad_location_id
       LEFT JOIN campaign_photos p ON p.campaign_lead_id = c.id
      WHERE c.id = $1
      GROUP BY c.id, q.quote_no`,
    [campaignId]
  );
  return result.rows[0] || null;
}

export function buildProofOfRunSummary(campaign) {
  const locations = Array.isArray(campaign.locations) ? campaign.locations : [];
  const locationText = locations.length
    ? locations.map((item) => {
      const route = item.route_tags ? ` (${clean(item.route_tags)})` : "";
      return `${clean(item.name)}${route}`;
    }).join(", ")
    : clean(campaign.location);
  const proofText = Number(campaign.proof_photo_count || 0) > 0
    ? `${campaign.proof_photo_count} proof photo(s) available`
    : "Proof record available on request";
  const quoteText = campaign.quote_no ? `Quote ${clean(campaign.quote_no)}` : "Quote reference not recorded";
  return [
    `OD ADS proof-of-run summary for campaign #${campaign.id}`,
    `Customer type: ${customerTypeLabel(campaign)}`,
    `Campaign: ${clean(campaign.business_name)}${campaign.campaign_type ? ` — ${clean(campaign.campaign_type)}` : ""}`,
    `Location/route: ${locationText}`,
    `Active window: ${dateLabel(campaign.start_date)} to ${dateLabel(campaign.end_at || campaign.end_date)}`,
    `References: ${quoteText}; ${proofText}`
  ].join("\n");
}

export function buildPostExpiryReminder(campaign, offsetDays) {
  const renewal = publicRenewalLink(campaign);
  const fallback = whatsappLink(`OD ADS renewal for campaign ${campaign.id}`);
  return [
    customerExpiryCopy(campaign, offsetDays),
    "Renew cheyakapothe service/display stop ga continue avtundi.",
    buildProofOfRunSummary(campaign),
    `Renewal link: ${renewal}`,
    `WhatsApp fallback: ${fallback}`
  ].join("\n");
}

export async function sendPostExpiryReminder(campaign, offsetDays) {
  const message = buildPostExpiryReminder(campaign, offsetDays);
  const phone = campaign.phone_normalized || campaign.phone;
  if (!phone) return { sent: false, skipped: true, reason: "customer_phone_missing", whatsapp: whatsappLink(message) };
  const result = await sendWhatsApp(message, phone);
  return { ...result, whatsapp: whatsappLink(message) };
}

export async function processPostExpiryReminders() {
  const days = parsePostExpiryReminderDays();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const offsetDays of days) {
      await client.query(
        `INSERT INTO campaign_expiry_reminders (campaign_lead_id, offset_days, due_at)
         SELECT c.id, $1, COALESCE(c.end_at, ((c.end_date + INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata')) + ($1 * INTERVAL '1 day')
           FROM campaign_leads c
          WHERE c.status = 'completed'
            AND c.ended_reason = 'time_expired'
            AND (c.end_at IS NOT NULL OR c.end_date IS NOT NULL)
            AND NOT EXISTS (
              SELECT 1 FROM campaign_leads renewed
               WHERE renewed.renewed_from_id = c.id
                 AND renewed.status IN ('active', 'planned')
            )
         ON CONFLICT (campaign_lead_id, offset_days) DO NOTHING`,
        [offsetDays]
      );
    }

    const claimed = await client.query(
      `UPDATE campaign_expiry_reminders r
          SET claimed_at = NOW(), attempts = r.attempts + 1, last_error_code = NULL
        FROM campaign_leads c
       WHERE r.id IN (
         SELECT pending.id
           FROM campaign_expiry_reminders pending
           JOIN campaign_leads pending_campaign ON pending_campaign.id = pending.campaign_lead_id
          WHERE pending.sent_at IS NULL
            AND pending.due_at <= NOW()
            AND (pending.claimed_at IS NULL OR pending.claimed_at < NOW() - INTERVAL '15 minutes')
            AND pending_campaign.status = 'completed'
            AND pending_campaign.ended_reason = 'time_expired'
            AND NOT EXISTS (
              SELECT 1 FROM campaign_leads renewed
               WHERE renewed.renewed_from_id = pending_campaign.id
                 AND renewed.status IN ('active', 'planned')
            )
          ORDER BY pending.due_at, pending.id
          FOR UPDATE SKIP LOCKED
       )
       AND c.id = r.campaign_lead_id
       RETURNING r.id, r.offset_days, c.id AS campaign_lead_id, c.phone_normalized, c.business_name, c.campaign_type,
                 c.location, c.start_date, c.end_date, c.end_at`,
      []
    );
    await client.query("COMMIT");

    let sent = 0;
    for (const reminder of claimed.rows) {
      try {
        const campaign = await loadProofOfRunSummary(reminder.campaign_lead_id);
        if (!campaign) throw Object.assign(new Error("CAMPAIGN_NOT_FOUND"), { code: "CAMPAIGN_NOT_FOUND" });
        const result = await sendPostExpiryReminder({ ...reminder, ...campaign }, reminder.offset_days);
        if (result.sent === true) {
          await pool.query("UPDATE campaign_expiry_reminders SET sent_at = NOW(), claimed_at = NULL WHERE id = $1", [reminder.id]);
          sent += 1;
        } else {
          await pool.query("UPDATE campaign_expiry_reminders SET claimed_at = NULL, last_error_code = $2 WHERE id = $1", [reminder.id, result.reason || "SKIPPED_UNCONFIGURED"]);
        }
      } catch (error) {
        await pool.query("UPDATE campaign_expiry_reminders SET claimed_at = NULL, last_error_code = $2 WHERE id = $1", [reminder.id, error.code || "REMINDER_FAILED"]).catch(() => {});
      }
    }
    return { configuredDays: days, claimed: claimed.rowCount, sent };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Post-expiry reminder sweep failed.", error.code || "REMINDER_SWEEP_FAILED");
    return { configuredDays: days, claimed: 0, sent: 0, error: true };
  } finally {
    client.release();
  }
}
