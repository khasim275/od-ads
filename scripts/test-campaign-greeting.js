import assert from "node:assert/strict";
import { buildCampaignGreeting } from "../services/customerGreetingText.js";

const message = buildCampaignGreeting({
  business_name: "Fresher",
  campaign_type: "Roadside campaign - WhatsApp promotion",
  location: "Markapur",
  start_date: "2026-12-05",
  end_date: "2026-12-07"
}, { name: "Kasim Valli", phone: "9000172499" });

assert.match(message, /Kasim Valli/);
assert.match(message, /Thank you for choosing OD ADS/);
assert.match(message, /Markapur/);
assert.match(message, /2026-12-05 to 2026-12-07/);
console.log("PASS campaign greeting content");
console.log("PASS customer greeting uses campaign dates and location");
