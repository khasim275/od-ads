import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { pool } from "../config/database.js";

const marker = "phase10_test_seed";
const client = await pool.connect();
try {
  await client.query("BEGIN");
  const existing = await client.query("SELECT value FROM app_settings WHERE key = $1 FOR UPDATE", [marker]);
  if (existing.rowCount) throw new Error("Phase 10 test fixtures already seeded.");
  const suffix = Date.now();
  const inquiry = await client.query(
    `INSERT INTO inquiries (name,business,email,phone,service,message,status,source)
     VALUES ('P10 TEST CUSTOMER','P10 TEST BUSINESS 9000000',$1,'9000000000','Mobile vehicle advertising','P10 TEST fixture','new','other') RETURNING id`,
    [`p10-test-${suffix}@example.invalid`]
  );
  const campaign = await client.query(
    `INSERT INTO campaign_leads (inquiry_id,business_name,campaign_type,location,budget,final_amount,start_date,end_date,status,notes,submission_id,public_token)
     VALUES ($1,'P10 TEST BUSINESS 9000000','P10 TEST campaign','P10 TEST location','9000000','9000000','2026-01-01','2026-01-02','completed','P10 TEST fixture',$2,$3) RETURNING id`,
    [inquiry.rows[0].id, randomUUID(), randomBytes(32).toString("hex")]
  );
  const location = await client.query("INSERT INTO ad_locations (name,location_type,visibility,route_tags,daily_rate_paise) VALUES ('P10 TEST location','vehicle','P10 TEST visibility','P10 TEST',9000000) RETURNING id", []);
  const quote = await client.query(
    `INSERT INTO quotes (inquiry_id,campaign_lead_id,quote_no,prepared_for,status,subtotal_paise,total_paise,valid_until,public_token)
     VALUES ($1,$2,$3,'P10 TEST CUSTOMER','accepted',9000000,9000000,'2099-12-31',$4) RETURNING id`,
    [inquiry.rows[0].id, campaign.rows[0].id, `P10-TEST-${suffix}`, randomBytes(32).toString("hex")]
  );
  await client.query("INSERT INTO quote_line_items (quote_id,ad_location_id,description,quantity_days,rate_paise,amount_paise) VALUES ($1,$2,'P10 TEST placement',1,9000000,9000000)", [quote.rows[0].id, location.rows[0].id]);
  const booking = await client.query("INSERT INTO bookings (quote_id,campaign_lead_id,ad_location_id,start_date,end_date,status) VALUES ($1,$2,$3,'2026-01-01','2026-01-02','confirmed') RETURNING id", [quote.rows[0].id, campaign.rows[0].id, location.rows[0].id]);
  await client.query("INSERT INTO campaign_photos (campaign_lead_id,file_path,caption) VALUES ($1,'derived/phase10-test.jpg','P10 TEST fixture')", [campaign.rows[0].id]);
  await client.query("INSERT INTO admin_notifications (type,title,message,campaign_lead_id) VALUES ('system','P10 TEST notification','P10 TEST fixture',$1)", [campaign.rows[0].id]);
  await client.query("INSERT INTO audit_log (entity,entity_id,action,actor,after_json) VALUES ('campaign',$1,'seeded','phase10-test',$2)", [String(campaign.rows[0].id), JSON.stringify({ test: true })]);
  await client.query("INSERT INTO app_settings (key,value) VALUES ($1,$2)", [marker, JSON.stringify({ inquiryId: inquiry.rows[0].id, campaignId: campaign.rows[0].id, quoteId: quote.rows[0].id, bookingId: booking.rows[0].id, locationId: location.rows[0].id })]);
  await client.query("COMMIT");
  console.log(JSON.stringify({ inquiryId: inquiry.rows[0].id, campaignId: campaign.rows[0].id, quoteId: quote.rows[0].id, bookingId: booking.rows[0].id, locationId: location.rows[0].id }));
} catch (error) {
  try { await client.query("ROLLBACK"); } catch { /* rollback failure */ }
  throw error;
} finally { client.release(); await pool.end(); }
