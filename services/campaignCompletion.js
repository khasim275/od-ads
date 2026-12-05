import { query } from "../config/database.js";
import { notifyAdmin } from "./alerts.js";
import { whatsappLink } from "./quotePublic.js";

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
