import { sendWhatsApp } from "./alerts.js";
import { buildCampaignGreeting } from "./customerGreetingText.js";

function normalizePhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  return digits;
}

function greetingLink(phone, message) {
  const recipient = normalizePhone(phone);
  return recipient ? `https://wa.me/${recipient}?text=${encodeURIComponent(message)}` : null;
}

export async function sendCampaignGreeting(campaign, customer = {}) {
  const message = buildCampaignGreeting(campaign, customer);
  const fallback = greetingLink(customer.phone, message);
  if (!customer.phone) return { sent: false, skipped: true, reason: "customer_phone_missing", whatsapp: fallback };
  const result = await sendWhatsApp(message, customer.phone);
  return { ...result, whatsapp: fallback };
}
