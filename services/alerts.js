import nodemailer from "nodemailer";
import { query } from "../config/database.js";

const DEFAULT_CAP = 400;

function mailConfig() {
  const user = process.env.SMTP_USER || process.env.GMAIL_USER || process.env.MAIL_USER;
  const password = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || process.env.MAIL_APP_PASSWORD;
  if (!user || !password) return null;
  return {
    user,
    password,
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: Number.parseInt(process.env.SMTP_PORT || "587", 10) || 587,
    secure: String(process.env.SMTP_SECURE || "false").toLowerCase() === "true",
    from: process.env.MAIL_FROM || user
  };
}

function mailTransport() {
  const config = mailConfig();
  if (!config) return null;
  return {
    ...config,
    transporter: nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: { user: config.user, pass: config.password },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000
    })
  };
}

function recipients(value) {
  if (!value) return [];
  return (Array.isArray(value) ? value : String(value).split(","))
    .map((item) => String(item).trim()).filter(Boolean);
}

async function sendEmail(subject, text, options = {}) {
  const mail = mailTransport();
  if (!mail) return { sent: false, skipped: true, reason: "email_not_configured" };
  const to = recipients(options.to || process.env.MAIL_TO || "we.odads@gmail.com");
  const cc = recipients(options.cc);
  const bcc = recipients(options.bcc);
  const recipientCount = to.length + cc.length + bcc.length;
  if (!recipientCount) return { sent: false, skipped: true, reason: "no_recipient" };
  const cap = Math.min(Number.parseInt(process.env.EMAIL_DAILY_CAP || String(DEFAULT_CAP), 10) || DEFAULT_CAP, DEFAULT_CAP);
  const countResult = await query(
    "SELECT COUNT(*)::int AS count FROM email_log WHERE status = 'sent' AND created_at >= NOW() - INTERVAL '24 hours'"
  );
  if (countResult.rows[0].count + recipientCount > cap) {
    await query(
      "INSERT INTO email_log (to_address, subject, status, error) VALUES ($1, $2, 'skipped_limit', $3)",
      [to.join(","), subject, `Daily email cap of ${cap} reached.`]
    );
    return { sent: false, skipped: true, reason: "daily_cap" };
  }
  try {
    await mail.transporter.sendMail({ from: mail.from, to, cc, bcc, subject, text });
    await query(
      "INSERT INTO email_log (to_address, subject, status) VALUES ($1, $2, 'sent')",
      [[...to, ...cc, ...bcc].join(","), subject]
    );
    return { sent: true };
  } catch (error) {
    await query(
      "INSERT INTO email_log (to_address, subject, status, error) VALUES ($1, $2, 'failed', $3)",
      [[...to, ...cc, ...bcc].join(","), subject, error.code || error.message || "EMAIL_FAILED"]
    );
    console.error("Transactional email failed.", error.code || "EMAIL_FAILED");
    return { sent: false, error: error.code || "EMAIL_FAILED" };
  }
}

function whatsappConfig(recipientOverride = null) {
  const provider = String(process.env.WHATSAPP_PROVIDER || "").trim().toLowerCase();
  const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const accessToken = String(process.env.WHATSAPP_ACCESS_TOKEN || "").trim();
  const rawRecipient = recipientOverride || process.env.WHATSAPP_ADMIN_PHONE || process.env.WHATSAPP_NUMBER || "";
  const digits = String(rawRecipient).replace(/\D/g, "");
  const recipient = digits.length === 10 ? `91${digits}` : digits;
  if (provider !== "meta" || !phoneNumberId || !accessToken || !recipient) return null;
  return {
    version: process.env.WHATSAPP_API_VERSION || "v21.0",
    phoneNumberId,
    accessToken,
    recipient
  };
}

export async function sendWhatsApp(text, recipientOverride = null) {
  const config = whatsappConfig(recipientOverride);
  if (!config) return { sent: false, skipped: true, reason: "whatsapp_not_configured" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(
      `https://graph.facebook.com/${encodeURIComponent(config.version)}/${encodeURIComponent(config.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.accessToken}`
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: config.recipient,
          type: "text",
          text: { preview_url: true, body: String(text).slice(0, 4096) }
        }),
        signal: controller.signal
      }
    );
    if (!response.ok) return { sent: false, error: `WHATSAPP_HTTP_${response.status}` };
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error.name === "AbortError" ? "WHATSAPP_TIMEOUT" : "WHATSAPP_FAILED" };
  } finally {
    clearTimeout(timeout);
  }
}

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { sent: false, skipped: true };
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text })
  });
  if (!response.ok) throw new Error(`Telegram HTTP ${response.status}`);
  return { sent: true };
}

async function sendNtfy(title, text) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return { sent: false, skipped: true };
  const response = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
    method: "POST",
    headers: { "Title": title, "Content-Type": "text/plain; charset=utf-8" },
    body: text
  });
  if (!response.ok) throw new Error(`ntfy HTTP ${response.status}`);
  return { sent: true };
}

export async function notifyAdmin(title, text, options = {}) {
  const priority = options.priority === "normal" ? "normal" : "urgent";
  const result = { database: false, telegram: false, email: false, whatsapp: false, ntfy: false };
  try {
    await query(
      `INSERT INTO admin_notifications (type, title, message, link, priority)
       VALUES ('system', $1, $2, $3, $4)`,
      [title, text, options.link || null, priority]
    );
    result.database = true;
  } catch (error) {
    console.error("Admin notification database insert failed.", error.code || "DB_FAILED");
  }
  try { result.telegram = (await sendTelegram(`${title}\n\n${text}`)).sent === true; }
  catch (error) { console.error("Telegram alert failed.", error.message); }
  if (options.email !== false) {
    try { result.email = (await sendEmail(title, text)).sent === true; }
    catch (error) { console.error("Email alert failed.", error.code || error.message); }
  }
  if (options.whatsapp === true) {
    try { result.whatsapp = (await sendWhatsApp(`${title}\n\n${text}`)).sent === true; }
    catch (error) { console.error("WhatsApp alert failed.", error.code || "WHATSAPP_FAILED"); }
  }
  try { result.ntfy = (await sendNtfy(title, text)).sent === true; }
  catch (error) { console.error("ntfy alert failed.", error.message); }
  console.info("Admin alert dispatched.", { title, priority, channels: result });
  return result;
}

export { sendEmail };
