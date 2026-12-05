import assert from "node:assert/strict";
import { buildPostExpiryReminder, buildProofOfRunSummary, customerExpiryCopy, parsePostExpiryReminderDays } from "../services/proofOfRun.js";

const campaign = {
  id: 900000001,
  business_name: "TEST CAMPAIGN",
  campaign_type: "Roadside",
  location: "Hyderabad route",
  start_date: "2026-12-01",
  end_date: "2026-12-03",
  locations: [{ name: "Test Junction", route_tags: "Ameerpet route" }],
  quote_no: "ODQ-TEST-001",
  proof_photo_count: 2
};

assert.deepEqual(parsePostExpiryReminderDays("7,3,3,invalid,0,366"), [3, 7]);
assert.deepEqual(parsePostExpiryReminderDays(""), [3, 7]);
const summary = buildProofOfRunSummary(campaign);
assert.match(summary, /Location\/route: Test Junction \(Ameerpet route\)/);
assert.match(summary, /Customer type: roadside\/outdoor advertising campaign/);
assert.match(summary, /Active window:/);
assert.match(summary, /ODQ-TEST-001/);
assert.match(summary, /2 proof photo\(s\) available/);
const reminder = buildPostExpiryReminder(campaign, 3);
assert.match(reminder, /\+3d/);
assert.match(reminder, /renew/i);
assert.match(reminder, /wa\.me/);
assert.match(customerExpiryCopy({ campaign_type: "Mobile vehicle advertising" }), /mobile vehicle advertising campaign/);
assert.match(customerExpiryCopy({ campaign_type: "Roadside Hoarding" }), /roadside\/outdoor advertising campaign/);
assert.match(customerExpiryCopy({ campaign_type: "Campaign consultation" }), /consultation/);
console.log("PASS: post-expiry cadence parses configured offsets");
console.log("PASS: proof-of-run summary includes route, active window, quote, and proof reference");
console.log("PASS: expiry text is customized for mobile, roadside, and consultation customers");
console.log("PASS: reminder includes renewal and wa.me fallback links");
