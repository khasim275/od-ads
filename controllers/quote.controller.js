import { createHash, randomBytes } from "node:crypto";
import { pool, query } from "../config/database.js";
import { sendEmail } from "../services/alerts.js";

function tokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits ? digits.slice(-10) : null;
}

function asInteger(value, label, minimum = 0) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum) throw new Error(`${label} must be a non-negative integer.`);
  return number;
}

function publicBaseUrl() {
  return (process.env.PUBLIC_BASE_URL || process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, "");
}

function quoteNumber() {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `ODQ-${stamp}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

async function getCustomerForQuote(client, body) {
  if (body.inquiry_id) {
    const result = await client.query("SELECT id, name, business, email, phone FROM inquiries WHERE id = $1 FOR SHARE", [body.inquiry_id]);
    if (!result.rows[0]) return null;
    return { ...result.rows[0], inquiry_id: result.rows[0].id };
  }
  if (body.campaign_lead_id) {
    const result = await client.query(
      `SELECT c.id AS campaign_lead_id, c.business_name AS business, i.id AS inquiry_id,
              i.name, i.email, i.phone
       FROM campaign_leads c LEFT JOIN inquiries i ON i.id = c.inquiry_id
       WHERE c.id = $1 FOR SHARE`,
      [body.campaign_lead_id]
    );
    return result.rows[0] || null;
  }
  return null;
}

export async function createQuote(req, res, next) {
  const body = req.body || {};
  const items = Array.isArray(body.line_items) ? body.line_items : [];
  if (items.length === 0 || (!body.inquiry_id && !body.campaign_lead_id)) {
    return res.status(400).json({ ok: false, error: "A customer and at least one quote line item are required." });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const customer = await getCustomerForQuote(client, body);
    if (!customer) { await client.query("ROLLBACK"); return res.status(404).json({ ok: false, error: "Customer not found." }); }
    const locationIds = [...new Set(items.map((item) => asInteger(item.ad_location_id, "Location ID", 1)))].sort((a, b) => a - b);
    const locations = await client.query("SELECT * FROM ad_locations WHERE id = ANY($1::bigint[]) AND is_active = TRUE ORDER BY id FOR UPDATE", [locationIds]);
    if (locations.rowCount !== locationIds.length) { await client.query("ROLLBACK"); return res.status(400).json({ ok: false, error: "One or more advertising locations are unavailable." }); }
    const rates = new Map(locations.rows.map((location) => [String(location.id), Number(location.daily_rate_paise)]));
    const prepared = items.map((item) => {
      const quantity = asInteger(item.quantity_days || 1, "Quantity", 1);
      const rate = item.rate_paise == null ? rates.get(String(item.ad_location_id)) : asInteger(item.rate_paise, "Rate");
      const amount = rate * quantity;
      if (!Number.isSafeInteger(amount)) throw new Error("Quote amount is too large.");
      return { locationId: asInteger(item.ad_location_id, "Location ID", 1), description: String(item.description || "OD ADS advertising placement").slice(0, 240), quantity, rate, amount };
    });
    const subtotal = prepared.reduce((sum, item) => sum + item.amount, 0);
    const discount = asInteger(body.discount_paise || 0, "Discount");
    const gstPercent = Number(body.gst_percent || 0);
    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 28) throw new Error("GST must be between 0 and 28 percent.");
    const taxable = Math.max(0, subtotal - discount);
    const gst = Math.round(taxable * gstPercent / 100);
    const total = taxable + gst;
    const validUntil = body.valid_until || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const quote = await client.query(
      `INSERT INTO quotes (inquiry_id, campaign_lead_id, quote_no, prepared_for, subtotal_paise, discount_paise,
         gst_percent, gst_amount_paise, total_paise, valid_until, quote_terms, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [customer.inquiry_id || body.inquiry_id || null, body.campaign_lead_id || null, quoteNumber(), customer.name || customer.business,
        subtotal, discount, gstPercent, gst, total, validUntil, body.quote_terms || null, req.user.id]
    );
    for (const item of prepared) {
      await client.query(
        `INSERT INTO quote_line_items (quote_id, ad_location_id, description, quantity_days, rate_paise, amount_paise)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [quote.rows[0].id, item.locationId, item.description, item.quantity, item.rate, item.amount]
      );
    }
    await client.query("COMMIT");
    return res.status(201).json({ ok: true, quote: quote.rows[0] });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return next(error);
  } finally { client?.release(); }
}

async function loadQuote(client, condition, values, publicView = false) {
  const quoteResult = await client.query(
    `SELECT q.*, i.name, i.email, i.phone, i.business, i.service
     FROM quotes q LEFT JOIN inquiries i ON i.id = q.inquiry_id WHERE ${condition} ${publicView ? "AND q.deleted_at IS NULL" : ""}`,
    values
  );
  const quote = quoteResult.rows[0];
  if (!quote) return null;
  const items = await client.query(
    `SELECT li.id, li.description, li.quantity_days, li.rate_paise, li.amount_paise,
            li.ad_location_id, al.name AS location_name, al.location_type, al.visibility, al.route_tags
     FROM quote_line_items li LEFT JOIN ad_locations al ON al.id = li.ad_location_id
     WHERE li.quote_id = $1 ORDER BY li.id`,
    [quote.id]
  );
  return { ...quote, line_items: items.rows };
}

export async function getAdminQuote(req, res, next) {
  try { const quote = await loadQuote(pool, "q.id = $1", [req.params.id]); if (!quote) return res.status(404).json({ ok: false, error: "Quote not found." }); return res.json({ ok: true, quote }); }
  catch (error) { return next(error); }
}

export async function sendQuote(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const quote = await loadQuote(client, "q.id = $1", [req.params.id]);
    if (!quote) { await client.query("ROLLBACK"); return res.status(404).json({ ok: false, error: "Quote not found." }); }
    const rawToken = randomBytes(32).toString("hex");
    await client.query("UPDATE quotes SET public_token = $2, status = 'sent', updated_at = NOW() WHERE id = $1", [quote.id, tokenHash(rawToken)]);
    await client.query("COMMIT");
    const link = `${publicBaseUrl()}/q/${rawToken}`;
    let email = { sent: false, skipped: true };
    if (quote.email) email = await sendEmail(`OD ADS quote ${quote.quote_no}`, `Your OD ADS quote ${quote.quote_no} is ready: ${link}`, { to: quote.email });
    return res.json({ ok: true, quote_link: link, quote_sent: email.sent === true, email });
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); return next(error); } finally { client.release(); }
}

export async function getPublicQuote(req, res, next) {
  try {
    const quote = await loadQuote(pool, "q.public_token = $1", [tokenHash(req.params.token)], true);
    if (!quote) return res.status(404).json({ ok: false, error: "Quote not found." });
    await query("UPDATE quotes SET viewed_at = COALESCE(viewed_at, NOW()) WHERE id = $1", [quote.id]);
    if (quote.valid_until < new Date().toISOString().slice(0, 10) && !["accepted", "rejected"].includes(quote.status)) return res.status(410).json({ ok: false, error: "This quote has expired." });
    return res.json({ ok: true, quote: { quote_no: quote.quote_no, prepared_for: quote.prepared_for, status: quote.status, valid_until: quote.valid_until, subtotal_paise: quote.subtotal_paise, discount_paise: quote.discount_paise, gst_percent: quote.gst_percent, gst_amount_paise: quote.gst_amount_paise, total_paise: quote.total_paise, quote_terms: quote.quote_terms, line_items: quote.line_items } });
  } catch (error) { return next(error); }
}

async function lockQuoteResources(client, token) {
  const hash = tokenHash(token);
  const locations = await client.query("SELECT al.id FROM ad_locations al JOIN quote_line_items li ON li.ad_location_id = al.id JOIN quotes q ON q.id = li.quote_id WHERE q.public_token = $1 ORDER BY al.id FOR UPDATE", [hash]);
  const quoteResult = await client.query("SELECT * FROM quotes WHERE public_token = $1 FOR UPDATE", [hash]);
  return { quote: quoteResult.rows[0], locationIds: locations.rows.map((row) => row.id) };
}

export async function acceptQuote(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { quote, locationIds } = await lockQuoteResources(client, req.params.token);
    if (!quote) { await client.query("ROLLBACK"); return res.status(404).json({ ok: false, error: "Quote not found." }); }
    if (quote.valid_until < new Date().toISOString().slice(0, 10)) { await client.query("ROLLBACK"); return res.status(410).json({ ok: false, error: "This quote has expired." }); }
    if (quote.status !== "sent") { await client.query("ROLLBACK"); return res.status(409).json({ ok: false, error: "This quote has already been answered." }); }
    const overlap = await client.query("SELECT id FROM bookings WHERE ad_location_id = ANY($1::bigint[]) AND status <> 'cancelled' AND deleted_at IS NULL AND start_date <= $3 AND end_date >= $2 FOR UPDATE", [locationIds, req.body.start_date, req.body.end_date]);
    if (overlap.rowCount) { await client.query("ROLLBACK"); return res.status(409).json({ ok: false, error: "One or more requested advertising locations are already booked." }); }
    const bookings = [];
    for (const locationId of locationIds) {
      const booking = await client.query("INSERT INTO bookings (quote_id, ad_location_id, start_date, end_date, status) VALUES ($1,$2,$3,$4,'confirmed') RETURNING *", [quote.id, locationId, req.body.start_date, req.body.end_date]);
      bookings.push(booking.rows[0]);
    }
    await client.query("UPDATE quotes SET status = 'accepted', responded_at = NOW(), accepted_name = $2, accepted_ip_hash = $3 WHERE id = $1", [quote.id, req.body.name || null, createHash("sha256").update(`${req.ip || ""}${process.env.JWT_SECRET || ""}`).digest("hex")]);
    if (quote.inquiry_id) await client.query("UPDATE inquiries SET status = 'won' WHERE id = $1", [quote.inquiry_id]);
    await client.query("COMMIT");
    return res.json({ ok: true, status: "accepted", bookings });
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); return next(error); } finally { client.release(); }
}

export async function rejectQuote(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { quote } = await lockQuoteResources(client, req.params.token);
    if (!quote) { await client.query("ROLLBACK"); return res.status(404).json({ ok: false, error: "Quote not found." }); }
    if (quote.status === "accepted") { await client.query("ROLLBACK"); return res.status(409).json({ ok: false, error: "An accepted quote cannot be rejected." }); }
    await client.query("UPDATE quotes SET status = 'rejected', responded_at = NOW(), rejection_reason = $2 WHERE id = $1", [quote.id, String(req.body.reason || "").slice(0, 500) || null]);
    await client.query("COMMIT");
    return res.json({ ok: true, status: "rejected" });
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); return next(error); } finally { client.release(); }
}

export async function listCustomers(req, res, next) {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.json({ ok: true, customers: [] });
  const normalized = normalizePhone(q);
  try {
    const result = await query(
      `SELECT i.id AS inquiry_id, i.name, i.business, i.email, i.phone, i.phone_normalized, i.status,
              i.source, i.created_at, c.id AS campaign_lead_id
       FROM inquiries i LEFT JOIN campaign_leads c ON c.inquiry_id = i.id
       WHERE i.name ILIKE $1 OR i.business ILIKE $1 OR i.email ILIKE $1 OR i.phone ILIKE $1
          OR ($2::text IS NOT NULL AND i.phone_normalized = $2)
       ORDER BY i.created_at DESC LIMIT 50`, [`%${q}%`, normalized]);
    return res.json({ ok: true, customers: result.rows });
  } catch (error) { return next(error); }
}

export async function getCustomer(req, res, next) {
  try {
    const normalized = normalizePhone(req.params.phone);
    if (!normalized) return res.status(400).json({ ok: false, error: "A valid phone number is required." });
    const result = await query(
      `SELECT i.*, c.id AS campaign_lead_id, c.status AS campaign_status, c.start_date, c.end_date
       FROM inquiries i LEFT JOIN campaign_leads c ON c.inquiry_id = i.id
       WHERE i.phone_normalized = $1 ORDER BY i.created_at DESC`, [normalized]
    );
    if (!result.rowCount) return res.status(404).json({ ok: false, error: "Customer not found." });
    return res.json({ ok: true, phone_normalized: normalized, inquiries: result.rows });
  } catch (error) { return next(error); }
}
