import { pool } from "../config/database.js";
import { notifyAdmin } from "./alerts.js";
import { runBackup } from "./backup.js";
import { sendCustomerExpiryAlert } from "./campaignCompletion.js";
import { processPostExpiryReminders } from "./proofOfRun.js";

const subscribers = new Set();
let schedulerTimer = null;
let sweepInProgress = false;

async function recordSchedulerRun(success, error = null) {
  try {
    await pool.query(
      `INSERT INTO scheduler_state (job_name, last_run_at, last_success_at, last_error, run_count, updated_at)
       VALUES ('campaign_lifecycle', NOW(), CASE WHEN $1 THEN NOW() ELSE NULL END, $2, 1, NOW())
       ON CONFLICT (job_name) DO UPDATE SET
         last_run_at = NOW(),
         last_success_at = CASE WHEN $1 THEN NOW() ELSE scheduler_state.last_success_at END,
         last_error = $2,
         run_count = scheduler_state.run_count + 1,
         updated_at = NOW()` ,
      [success, error]
    );
  } catch (stateError) {
    console.error("Scheduler state update failed.", stateError.code || "UNKNOWN");
  }
}

export async function getSchedulerStatus() {
  const result = await pool.query(
    "SELECT job_name, last_run_at, last_success_at, last_error, run_count FROM scheduler_state ORDER BY job_name"
  );
  return { jobs: result.rows, timerActive: Boolean(schedulerTimer) };
}

async function runDailyBackupIfDue() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date()).reduce((all, part) => ({ ...all, [part.type]: part.value }), {});
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  if (parts.hour !== "02") return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lock = await client.query("SELECT pg_try_advisory_xact_lock(hashtextextended('odads-daily-backup', 0)) AS locked");
    if (!lock.rows[0].locked) {
      await client.query("ROLLBACK");
      return;
    }
    const current = await client.query("SELECT value FROM app_state WHERE key = 'last_backup_date'");
    if (current.rows[0]?.value === today) {
      await client.query("COMMIT");
      return;
    }
    await runBackup();
    await client.query(
      `INSERT INTO app_state (key, value, updated_at) VALUES ('last_backup_date', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()`,
      [today]
    );
    await client.query("COMMIT");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* ignore rollback failure */ }
    console.error("Scheduled backup failed.", error.message);
  } finally {
    client.release();
  }
}

function formatCurrencyInr(amount) {
  if (amount == null || Number.isNaN(Number(amount))) return "Not set";
  return `₹${Number(amount).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function parseCampaignDate(value, campaignId, fieldName) {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    console.error("Campaign date is invalid.", { campaignId, fieldName });
    return null;
  }
  return date;
}

function formatEndLabel(campaign) {
  if (campaign.end_at) {
    const endAt = parseCampaignDate(campaign.end_at, campaign.id, "end_at");
    if (!endAt) return "Date unavailable";
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata"
    }).format(endAt);
  }
  if (campaign.end_date) {
    const dateOnly = String(campaign.end_date).slice(0, 10);
    const endDate = parseCampaignDate(`${dateOnly}T00:00:00Z`, campaign.id, "end_date");
    if (!endDate) return "Date unavailable";
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeZone: "UTC"
    }).format(endDate);
  }
  return "No end date";
}

/**
 * Registers an SSE listener for real-time admin notification events.
 * @param {(payload: object) => void} listener
 * @returns {() => void}
 */
export function subscribeNotifications(listener) {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

function broadcastNotification(payload) {
  for (const listener of subscribers) {
    try {
      listener(payload);
    } catch {
      subscribers.delete(listener);
    }
  }
}

/**
 * Checks planned/active campaigns for automatic start, expiry alerts, and auto-stop.
 * Safe to invoke on a schedule or manually via API.
 * @returns {Promise<{started: number, autoStopped: number, warned24h: number, warned3d: number}>}
 */
export async function runCampaignLifecycleSweep() {
  if (sweepInProgress) {
    return { started: 0, autoStopped: 0, warned24h: 0, warned3d: 0, skipped: true };
  }
  sweepInProgress = true;
  await recordSchedulerRun(false, "RUNNING");

  const pendingEmails = [];
  const pendingCustomerExpiryAlerts = [];
  const createdNotifications = [];
  let client;
  let transactionOpen = false;

  try {
    client = await pool.connect();
    await client.query("BEGIN");
    transactionOpen = true;

    const effectiveEndSql = "COALESCE(end_at, ((end_date + INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata'))";

    // 1. Auto-start planned campaigns whose start_date has arrived (and not already expired)
    const startedResult = await client.query(
      `UPDATE campaign_leads
       SET status = 'active'
       WHERE status = 'planned'
         AND start_date IS NOT NULL
         AND start_date <= (NOW() AT TIME ZONE 'Asia/Kolkata')::date
         AND (
           (end_at IS NULL AND end_date IS NULL)
           OR ${effectiveEndSql} > NOW()
         )
       RETURNING *`
    );

    for (const campaign of startedResult.rows) {
      await client.query(
        `INSERT INTO campaign_events (campaign_lead_id, event_type, event_note)
         VALUES ($1, 'campaign_started', 'Campaign automatically activated on its scheduled start date.')`,
        [campaign.id]
      );
      const notifResult = await client.query(
        `INSERT INTO admin_notifications (type, title, message, link, campaign_lead_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          "campaign_started",
          `Campaign live: ${campaign.business_name}`,
          `${campaign.campaign_type || "Campaign"} at ${campaign.location || "assigned route"} is now active.`,
          `/admin/campaigns/${campaign.id}`,
          campaign.id
        ]
      );
      createdNotifications.push(notifResult.rows[0]);
    }

    // 2. Auto-stop active campaigns whose scheduled end date/time has elapsed
    const stoppedResult = await client.query(
      `UPDATE campaign_leads
       SET status = 'completed',
           ended_reason = 'time_expired',
           auto_stopped_at = NOW(),
           expiry_alert_stage = 'expired',
           expiry_alert_sent_at = NOW()
       WHERE status = 'active'
         AND auto_stop = TRUE
         AND (end_at IS NOT NULL OR end_date IS NOT NULL)
         AND expiry_alert_sent_at IS NULL
         AND ${effectiveEndSql} <= NOW()
       RETURNING *`
    );

    for (const campaign of stoppedResult.rows) {
      const endLabel = formatEndLabel(campaign);
      const revenueLabel = formatCurrencyInr(campaign.final_amount);
      await client.query(
        `INSERT INTO campaign_events (campaign_lead_id, event_type, event_note)
         VALUES ($1, 'campaign_auto_stopped', $2)`,
        [
          campaign.id,
          `Campaign automatically stopped after reaching end schedule (${endLabel}). Revenue: ${revenueLabel}.`
        ]
      );
      const notifResult = await client.query(
        `INSERT INTO admin_notifications (type, title, message, link, campaign_lead_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          "campaign_auto_stopped",
          `Campaign auto-stopped: ${campaign.business_name}`,
          `Scheduled time ended (${endLabel}). Revenue logged: ${revenueLabel}. Click to review or renew.`,
          `/admin/campaigns/${campaign.id}`,
          campaign.id
        ]
      );
      createdNotifications.push(notifResult.rows[0]);
      pendingCustomerExpiryAlerts.push(campaign);
      pendingEmails.push({
        campaign,
        subject: `OD ADS: Campaign auto-stopped — ${campaign.business_name} (#${campaign.id})`,
        title: `Campaign #${campaign.id} (${campaign.business_name}) has automatically stopped`,
        summary: `Customer ${campaign.business_name || "unknown"} (${campaign.phone_normalized || "phone unavailable"}), campaign #${campaign.id}, reached its scheduled end (${endLabel}) and was marked Completed. Block/stop display and services if not renewed. Revenue: ${revenueLabel}.`
      });
    }

    // 3. 24-hour expiry warnings
    const warn24Result = await client.query(
      `UPDATE campaign_leads
       SET expiry_alert_stage = '24h'
       WHERE status = 'active'
         AND (end_at IS NOT NULL OR end_date IS NOT NULL)
         AND ${effectiveEndSql} > NOW()
         AND ${effectiveEndSql} <= NOW() + INTERVAL '24 hours'
         AND (expiry_alert_stage IS NULL OR expiry_alert_stage = '3d')
       RETURNING *`
    );

    for (const campaign of warn24Result.rows) {
      const endLabel = formatEndLabel(campaign);
      const notifResult = await client.query(
        `INSERT INTO admin_notifications (type, title, message, link, campaign_lead_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          "campaign_expiring_24h",
          `Ending within 24h: ${campaign.business_name}`,
          `Ends on ${endLabel}${campaign.auto_stop ? " (auto-stop enabled)" : ""}. Contact client for renewal.`,
          `/admin/campaigns/${campaign.id}`,
          campaign.id
        ]
      );
      createdNotifications.push(notifResult.rows[0]);
      pendingEmails.push({
        campaign,
        subject: `OD ADS Reminder: ${campaign.business_name} ends within 24 hours`,
        title: `Campaign #${campaign.id} (${campaign.business_name}) is ending soon`,
        summary: `Scheduled end: ${endLabel}. Reach out to the client if they want to extend or renew.`
      });
    }

    // 4. 3-day expiry warnings
    const warn3Result = await client.query(
      `UPDATE campaign_leads
       SET expiry_alert_stage = '3d'
       WHERE status = 'active'
         AND (end_at IS NOT NULL OR end_date IS NOT NULL)
         AND ${effectiveEndSql} > NOW() + INTERVAL '24 hours'
         AND ${effectiveEndSql} <= NOW() + INTERVAL '3 days'
         AND expiry_alert_stage IS NULL
       RETURNING *`
    );

    for (const campaign of warn3Result.rows) {
      const endLabel = formatEndLabel(campaign);
      const notifResult = await client.query(
        `INSERT INTO admin_notifications (type, title, message, link, campaign_lead_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          "campaign_expiring_3d",
          `Ending in 3 days: ${campaign.business_name}`,
          `Scheduled to end on ${endLabel}. Prepare renewal follow-up.`,
          `/admin/campaigns/${campaign.id}`,
          campaign.id
        ]
      );
      createdNotifications.push(notifResult.rows[0]);
    }

    await client.query("COMMIT");
    transactionOpen = false;

    for (const notification of createdNotifications) {
      broadcastNotification({ event: "notification", notification });
    }

    if (pendingEmails.length > 0) {
      void Promise.allSettled(pendingEmails.map((item) => notifyAdmin(
        item.title,
        item.summary,
        { email: true, whatsapp: true, link: `/admin/campaigns/${item.campaign.id}` }
      )));
    }
    if (pendingCustomerExpiryAlerts.length > 0) {
      await Promise.allSettled(pendingCustomerExpiryAlerts.map((campaign) => sendCustomerExpiryAlert(campaign)));
    }
    await processPostExpiryReminders();

    await recordSchedulerRun(true);

    return {
      started: startedResult.rowCount,
      autoStopped: stoppedResult.rowCount,
      warned24h: warn24Result.rowCount,
      warned3d: warn3Result.rowCount
    };
  } catch (error) {
    if (client && transactionOpen) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore rollback error
      }
    }
    console.error("Campaign lifecycle sweep failed.", error.code || error.message);
    await recordSchedulerRun(false, error.code || error.message);
    return { started: 0, autoStopped: 0, warned24h: 0, warned3d: 0, error: true };
  } finally {
    if (client) client.release();
    sweepInProgress = false;
  }
}

/**
 * Starts the periodic campaign auto-stop & expiry notification scheduler.
 * @param {number} [intervalMs=60000]
 */
export function startCampaignScheduler(intervalMs = 60_000) {
  if (schedulerTimer) return;
  void runCampaignLifecycleSweep();
  void runDailyBackupIfDue();
  schedulerTimer = setInterval(() => {
    void runCampaignLifecycleSweep();
    void runDailyBackupIfDue();
  }, intervalMs);
  if (typeof schedulerTimer.unref === "function") {
    schedulerTimer.unref();
  }
}

/**
 * Stops the periodic campaign scheduler cleanly during server shutdown.
 */
export function stopCampaignScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
