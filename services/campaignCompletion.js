import { query } from "../config/database.js";
import { notifyAdmin, sendWhatsApp } from "./alerts.js";
import { whatsappLink } from "./quotePublic.js";

function renewalLink(campaign) {
  const baseUrl = String(process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
  return baseUrl ? `${baseUrl}/#contact` : whatsappLink(`OD ADS renewal for campaign ${campaign.id}`);
}

export function buildCustomerExpiryAlert(campaign) {
  const link = renewalLink(campaign);
  const fallback = whatsappLink(`OD ADS renewal for campaign ${campaign.id}`);
  return [
    "Mee 3-day campaign validity ippudu expire ayindi.",
    "Campaign continue cheyalante ventane renewal chesukondi; lekapote campaign/service stop & cancel avtundi.",
    `Campaign reference: #${campaign.id}`,
    `Renewal link: ${link}`,
    `WhatsApp fallback: ${fallback}`
  ].join("\n");
}

export async function sendCustomerExpiryAlert(campaign) {
  const message = buildCustomerExpiryAlert(campaign);
  const phone = campaign.phone_normalized || campaign.phone;
  if (!phone) return { sent: false, skipped: true, reason: "customer_phone_missing", whatsapp: whatsappLink(message) };
  const result = await sendWhatsApp(message, phone);
  return { ...result, whatsapp: whatsappLink(message) };
}

export async function onCampaignCompleted(campaign) {
  const phone = campaign.phone_normalized;
  const message = `Hi ${campaign.business_name || "there"}, your OD ADS campaign has ended. Please contact us to renew.`;
  const teamMessage = `Campaign ended; stop services for campaign ${campaign.id}. Payment/balance status: ${campaign.payment_status || "review required"}.`;
  const customerLink = whatsappLink(message);
  const inserted = await query("INSERT INTO customer_messages (phone_normalized,kind,ref) VALUES ($1,'review_request',$2) ON CONFLICT (phone_normalized,kind) DO NOTHING RETURNING id", [phone || `campaign-${campaign.id}`, String(campaign.id)]);
  if (!inserted.rowCount) return { alreadyHandled: true, whatsapp: customerLink };
  await notifyAdmin("Campaign ended: stop services", `${teamMessage} WhatsApp action: ${whatsappLink(teamMessage)}`, { priority: "urgent", email: true, whatsapp: true, link: `/admin/campaigns/${campaign.id}` });
  return { alreadyHandled: false, whatsapp: customerLink };
}
