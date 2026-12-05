import { pool, query } from "../config/database.js";
import { notifyAdmin } from "../services/alerts.js";

/**
 * Saves a validated customer inquiry and starts its optional email notification.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function createInquiry(req, res, next) {
  const inquiry = req.validated.body;
  const elapsedMs = Date.now() - inquiry.form_started_at;

  if (inquiry.website_url || elapsedMs < 2_000) {
    return res.status(200).json({ ok: true });
  }

  let client;
  let savedInquiry;
  try {
    client = await pool.connect();
    let transactionStarted = false;
    try {
      await client.query("BEGIN");
      transactionStarted = true;
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [inquiry.email]
      );

      const duplicate = await client.query(
        `SELECT id
         FROM inquiries
         WHERE (submission_id = $1 AND $1 IS NOT NULL)
            OR (email = $2
           AND created_at >= NOW() - INTERVAL '10 minutes')
         LIMIT 1`,
        [inquiry.submission_id || null, inquiry.email]
      );

      if (duplicate.rowCount > 0) {
        await client.query("ROLLBACK");
        transactionStarted = false;
        console.info("Duplicate inquiry submission suppressed.");
        return res.status(200).json({ ok: true });
      }

      const result = await client.query(
        `INSERT INTO inquiries (
           name, business, email, phone, service, message, status, source,
           referrer, ip_address, user_agent, submission_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'new', $7, $8, $9, $10, $11)
         RETURNING id, name, business, email, phone, service, message, source, created_at`,
        [
          inquiry.name,
          inquiry.business,
          inquiry.email,
          inquiry.phone || null,
          inquiry.service,
          inquiry.message || null,
          inquiry.source,
          inquiry.referrer || null,
          req.ip || null,
          req.get("user-agent") || null,
          inquiry.submission_id || null
        ]
      );
      savedInquiry = result.rows[0];

      await client.query(
        `INSERT INTO inquiry_events (inquiry_id, event_type, event_note)
         VALUES ($1, 'created', $2)`,
        [savedInquiry.id, `Inquiry received from ${inquiry.source}.`]
      );

      await client.query("COMMIT");
      transactionStarted = false;
    } catch (error) {
      if (transactionStarted) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error("Inquiry transaction rollback failed.", rollbackError.code || "UNKNOWN");
        }
      }
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    return next(error);
  }

  void notifyAdmin(
    `New OD ADS inquiry (#${savedInquiry.id})`,
    [
      `Name: ${savedInquiry.name}`,
      `Business: ${savedInquiry.business}`,
      `Email: ${savedInquiry.email}`,
      `Phone: ${savedInquiry.phone || "Not provided"}`,
      `Service: ${savedInquiry.service}`,
      `Source: ${savedInquiry.source}`,
      `Message: ${savedInquiry.message || "Not provided"}`
    ].join("\n"),
    { email: true, whatsapp: true, link: `/admin/inquiries/${savedInquiry.id}` }
  ).catch((error) => console.error("Inquiry alert dispatch failed.", error?.code || "UNKNOWN"));

  return res.status(200).json({ ok: true });
}

/**
 * Stores a submitted showcase preview without delaying the browser's navigation.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function createShowcaseSubmission(req, res, next) {
  const submission = req.validated.body;
  try {
    const result = await query(
      `INSERT INTO showcase_submissions (
         business_name, headline, offer_text, phone_number, brand_color, ad_format, source
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'showcase_booking')
       RETURNING id`,
      [
        submission.business_name || null,
        submission.headline || null,
        submission.offer_text || null,
        submission.phone_number || null,
        submission.brand_color,
        submission.ad_format
      ]
    );
    return res.status(201).json({ ok: true, id: result.rows[0].id });
  } catch (error) {
    return next(error);
  }
}
