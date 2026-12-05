export function buildCampaignGreeting(campaign, customer = {}) {
  const name = String(customer.name || customer.business || campaign.business_name || "Customer").trim();
  const type = String(campaign.campaign_type || "advertising campaign").trim();
  const location = String(campaign.location || "your selected location").trim();
  const start = campaign.start_date ? String(campaign.start_date).slice(0, 10) : "the agreed start date";
  const end = campaign.end_date ? String(campaign.end_date).slice(0, 10) : "the agreed end date";
  return [
    `Hi ${name},`,
    "Thank you for choosing OD ADS.",
    `Your ${type} campaign for ${location} is recorded for ${start} to ${end}.`,
    "We will help you keep your campaign moving. For support or renewal, reply here or contact OD ADS.",
    "Thank you for trusting OD ADS."
  ].join("\n");
}
