import { pool, query } from "../config/database.js";
import { serializeCsv } from "../utils/csv.js";
import { sendCampaignGreeting } from "../services/customerGreeting.js";

const inquirySortColumns = {
  created_at: "i.created_at",
  updated_at: "i.updated_at",
  last_activity_at: "i.last_activity_at",
  name: "i.name",
  business: "i.business"
};
const campaignSortColumns = {
  created_at: "c.created_at",
  updated_at: "c.updated_at",
  start_date: "c.start_date",
  end_date: "c.end_date",
  business_name: "c.business_name"
};
const inquiryCsvColumns = [
  { key: "id", header: "Inquiry ID" },
  { key: "name", header: "Name" },
  { key: "business", header: "Business" },
  { key: "email", header: "Email" },
  { key: "phone", header: "Phone" },
  { key: "service", header: "Service" },
  { key: "status", header: "Status" },
  { key: "source", header: "Source" },
  { key: "assigned_to_name", header: "Assigned To" },
  { key: "created_at", header: "Created At" },
  { key: "last_activity_at", header: "Last Activity" },
  { key: "message", header: "Message" }
];

function buildInquiryFilters(filters) {
  const conditions = [];
  const values = [];
  const add = (condition, value) => {
    values.push(value);
    conditions.push(condition.replace("?", `$${values.length}`));
  };
  if (filters.status) add("i.status = ?", filters.status);
  if (filters.source) add("i.source = ?", filters.source);
  if (filters.from) add("i.created_at >= ?::date", filters.from);
  if (filters.to) add("i.created_at < (?::date + INTERVAL '1 day')", filters.to);
  if (filters.q) {
    values.push(`%${filters.q}%`);
    const parameter = `$${values.length}`;
    conditions.push(
      `(i.name ILIKE ${parameter} OR i.business ILIKE ${parameter} OR
        i.email ILIKE ${parameter} OR i.phone ILIKE ${parameter} OR i.service ILIKE ${parameter})`
    );
  }
  return {
    where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "",
    values
  };
}

function buildCampaignFilters(filters) {
  const conditions = [];
  const values = [];
  if (filters.status) {
    values.push(filters.status);
    conditions.push(`c.status = $${values.length}`);
  }
  if (filters.q) {
    values.push(`%${filters.q}%`);
    const parameter = `$${values.length}`;
    conditions.push(
      `(c.business_name ILIKE ${parameter} OR c.campaign_type ILIKE ${parameter} OR
        c.location ILIKE ${parameter} OR c.budget ILIKE ${parameter})`
    );
  }
  return {
    where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "",
    values
  };
}

async function rollback(client) {
  try {
    await client.query("ROLLBACK");
  } catch (error) {
    console.error("Admin CRM transaction rollback failed.", error.code || "UNKNOWN");
  }
}

async function activeAssignee(client, userId) {
  if (userId == null) return { user: null };
  const result = await client.query(
    `SELECT id, name
     FROM admin_users
     WHERE id = $1 AND is_active = TRUE`,
    [userId]
  );
  if (!result.rows[0]) return { error: "The selected assignee is not an active team member." };
  return { user: result.rows[0] };
}

function inquirySelectSql() {
  return `SELECT i.id, i.name, i.business, i.email, i.phone, i.service, i.message,
                 i.status, i.source, i.referrer, i.utm_source, i.utm_medium,
                 i.utm_campaign, i.heard_about, i.assigned_to, au.name AS assigned_to_name,
                 i.first_contacted_at, i.closed_reason, i.closed_note,
                 i.last_activity_at, i.created_at, i.updated_at
          FROM inquiries i
          LEFT JOIN admin_users au ON au.id = i.assigned_to`;
}

/**
 * Lists inquiries with validated filters and bounded pagination.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function listAdminInquiries(req, res, next) {
  const filters = req.validated.query;
  const { where, values } = buildInquiryFilters(filters);
  const orderBy = inquirySortColumns[filters.sort];
  const offset = (filters.page - 1) * filters.limit;
  try {
    const [countResult, listResult] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total FROM inquiries i ${where}`, values),
      query(
        `${inquirySelectSql()}
         ${where}
         ORDER BY ${orderBy} ${filters.direction.toUpperCase()}, i.id DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, filters.limit, offset]
      )
    ]);
    const total = countResult.rows[0].total;
    return res.status(200).json({
      ok: true,
      inquiries: listResult.rows,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        total_pages: Math.ceil(total / filters.limit)
      }
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Exports all filtered inquiries as formula-safe UTF-8 CSV.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function exportAdminInquiries(req, res, next) {
  const { where, values } = buildInquiryFilters(req.validated.query);
  try {
    const result = await query(
      `${inquirySelectSql()}
       ${where}
       ORDER BY i.created_at DESC, i.id DESC`,
      values
    );
    const date = new Date().toISOString().slice(0, 10);
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="odads-inquiries-${date}.csv"`);
    return res.status(200).send(serializeCsv(result.rows, inquiryCsvColumns));
  } catch (error) {
    return next(error);
  }
}

/**
 * Returns an inquiry with its event history and any linked campaign.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function getAdminInquiry(req, res, next) {
  const inquiryId = req.validated.params.id;
  try {
    const [inquiryResult, eventsResult, campaignResult] = await Promise.all([
      query(`${inquirySelectSql()} WHERE i.id = $1`, [inquiryId]),
      query(
        `SELECT e.id, e.event_type, e.event_note, e.created_at, e.created_by,
                au.name AS created_by_name
         FROM inquiry_events e
         LEFT JOIN admin_users au ON au.id = e.created_by
         WHERE e.inquiry_id = $1
         ORDER BY e.created_at DESC, e.id DESC`,
        [inquiryId]
      ),
      query(
        `SELECT id, business_name, campaign_type, location, budget, final_amount,
                start_date, end_date, status, assigned_to, created_at, updated_at
         FROM campaign_leads
         WHERE inquiry_id = $1`,
        [inquiryId]
      )
    ]);
    const inquiry = inquiryResult.rows[0];
    if (!inquiry) return res.status(404).json({ ok: false, error: "Inquiry not found." });
    return res.status(200).json({
      ok: true,
      inquiry,
      events: eventsResult.rows,
      campaign_lead: campaignResult.rows[0] || null
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Updates inquiry fields and records status, assignment, and note events atomically.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function updateAdminInquiry(req, res, next) {
  const inquiryId = req.validated.params.id;
  const changes = req.validated.body;
  let client;
  let transactionOpen = false;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    transactionOpen = true;
    const currentResult = await client.query(
      `SELECT id, status, source, assigned_to
       FROM inquiries
       WHERE id = $1
       FOR UPDATE`,
      [inquiryId]
    );
    const current = currentResult.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      return res.status(404).json({ ok: false, error: "Inquiry not found." });
    }

    let assignee = null;
    if (Object.hasOwn(changes, "assigned_to") && changes.assigned_to != null) {
      const assigneeResult = await activeAssignee(client, changes.assigned_to);
      if (assigneeResult.error) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        return res.status(400).json({ ok: false, error: assigneeResult.error });
      }
      assignee = assigneeResult.user;
    }

    const assignments = [];
    const values = [inquiryId];
    const set = (column, value) => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };
    if (Object.hasOwn(changes, "status")) set("status", changes.status);
    if (Object.hasOwn(changes, "source")) set("source", changes.source);
    if (Object.hasOwn(changes, "assigned_to")) set("assigned_to", changes.assigned_to);

    let updated = current;
    if (assignments.length) {
      const updatedResult = await client.query(
        `UPDATE inquiries
         SET ${assignments.join(", ")}
         WHERE id = $1
         RETURNING id, name, business, email, phone, service, message, status, source,
                   assigned_to, last_activity_at, created_at, updated_at`,
        values
      );
      updated = updatedResult.rows[0];
    }

    if (changes.status && changes.status !== current.status) {
      await client.query(
        `INSERT INTO inquiry_events (inquiry_id, event_type, event_note, created_by)
         VALUES ($1, 'status_change', $2, $3)`,
        [inquiryId, `Status changed from ${current.status} to ${changes.status}.`, req.user.id]
      );
    }
    if (Object.hasOwn(changes, "assigned_to") && changes.assigned_to !== current.assigned_to) {
      await client.query(
        `INSERT INTO inquiry_events (inquiry_id, event_type, event_note, created_by)
         VALUES ($1, 'assigned', $2, $3)`,
        [
          inquiryId,
          assignee ? `Assigned to ${assignee.name}.` : "Assignment cleared.",
          req.user.id
        ]
      );
    }
    if (changes.notes) {
      await client.query(
        `INSERT INTO inquiry_events (inquiry_id, event_type, event_note, created_by)
         VALUES ($1, 'note', $2, $3)`,
        [inquiryId, changes.notes, req.user.id]
      );
    }

    const refreshed = await client.query(`${inquirySelectSql()} WHERE i.id = $1`, [inquiryId]);
    await client.query("COMMIT");
    transactionOpen = false;
    return res.status(200).json({ ok: true, inquiry: refreshed.rows[0] || updated });
  } catch (error) {
    if (client && transactionOpen) await rollback(client);
    return next(error);
  } finally {
    if (client) client.release();
  }
}

/**
 * Adds a follow-up event to an inquiry's permanent timeline.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function createInquiryEvent(req, res, next) {
  const inquiryId = req.validated.params.id;
  const { event_type: eventType, event_note: eventNote } = req.validated.body;
  let client;
  let transactionOpen = false;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    transactionOpen = true;
    const inquiry = await client.query(
      "SELECT id FROM inquiries WHERE id = $1 FOR UPDATE",
      [inquiryId]
    );
    if (!inquiry.rows[0]) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      return res.status(404).json({ ok: false, error: "Inquiry not found." });
    }
    const event = await client.query(
      `INSERT INTO inquiry_events (inquiry_id, event_type, event_note, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id, inquiry_id, event_type, event_note, created_by, created_at`,
      [inquiryId, eventType, eventNote || null, req.user.id]
    );
    await client.query("COMMIT");
    transactionOpen = false;
    return res.status(201).json({ ok: true, event: event.rows[0] });
  } catch (error) {
    if (client && transactionOpen) await rollback(client);
    return next(error);
  } finally {
    if (client) client.release();
  }
}

function customerPhoneLinks(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  const customerDigits = digits.length === 12 && digits.startsWith("91")
    ? digits.slice(2)
    : digits.length === 11 && digits.startsWith("0")
      ? digits.slice(1)
      : digits;
  if (customerDigits.length !== 10) return { call_url: null, whatsapp_url: null };
  const message = encodeURIComponent("Hello, I am contacting you about your inquiry with OD ADS.");
  return {
    call_url: `tel:+91${customerDigits}`,
    whatsapp_url: `https://wa.me/91${customerDigits}?text=${message}`
  };
}

/**
 * Lists overdue open inquiries with customer contact links and attention levels.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function listAdminFollowups(req, res, next) {
  const search = req.validated.query.q;
  const values = [];
  let searchClause = "";
  if (search) {
    values.push(`%${search}%`);
    searchClause = `AND (i.name ILIKE $1 OR i.business ILIKE $1 OR i.phone ILIKE $1 OR i.service ILIKE $1)`;
  }
  const businessPhone = (process.env.BUSINESS_PHONE || "8247447276").replace(/\D/g, "");
  const whatsappNumber = (process.env.WHATSAPP_NUMBER || "918247447276").replace(/\D/g, "");
  try {
    const result = await query(
      `SELECT i.id, i.name, i.business, i.phone, i.service, i.status,
              i.created_at AS inquiry_date, i.last_activity_at,
              FLOOR(EXTRACT(EPOCH FROM (NOW() - i.last_activity_at)) / 86400)::int AS days_since_last_activity,
              CASE
                WHEN NOW() - i.last_activity_at > INTERVAL '2 days' THEN 'urgent'
                WHEN NOW() - i.last_activity_at > INTERVAL '1 day' THEN 'attention'
                ELSE 'normal'
              END AS attention_level
       FROM inquiries i
       WHERE i.status IN ('new', 'contacted')
       ${searchClause}
       ORDER BY days_since_last_activity DESC, i.last_activity_at ASC, i.id ASC`,
      values
    );
    const followups = result.rows.map((row) => ({
      ...row,
      ...customerPhoneLinks(row.phone)
    }));
    return res.status(200).json({
      ok: true,
      followups,
      business_phone: businessPhone,
      business_whatsapp_url: `https://wa.me/${whatsappNumber}`
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Lists active team members available for inquiry and campaign assignment.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function listAdminAssignees(_req, res, next) {
  try {
    const result = await query(
      `SELECT id, name, role
       FROM admin_users
       WHERE is_active = TRUE
       ORDER BY name ASC, id ASC`
    );
    return res.status(200).json({ ok: true, assignees: result.rows });
  } catch (error) {
    return next(error);
  }
}

/**
 * Creates a campaign lead, optionally linking and converting an inquiry.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function createCampaignLead(req, res, next) {
  const campaign = req.validated.body;
  let client;
  let transactionOpen = false;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    transactionOpen = true;

    let inquiry = null;
    if (campaign.inquiry_id != null) {
      const inquiryResult = await client.query(
        `SELECT id, name, business, email, phone, service, status
         FROM inquiries
         WHERE id = $1
         FOR UPDATE`,
        [campaign.inquiry_id]
      );
      inquiry = inquiryResult.rows[0];
      if (!inquiry) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        return res.status(404).json({ ok: false, error: "Linked inquiry not found." });
      }
      const existing = await client.query(
        "SELECT id FROM campaign_leads WHERE inquiry_id = $1",
        [campaign.inquiry_id]
      );
      if (existing.rows[0]) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        return res.status(409).json({
          ok: false,
          error: "This inquiry has already been converted to a campaign lead.",
          campaign_lead_id: existing.rows[0].id
        });
      }
    }

    const assigneeResult = await activeAssignee(client, campaign.assigned_to);
    if (assigneeResult.error) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      return res.status(400).json({ ok: false, error: assigneeResult.error });
    }

    const result = await client.query(
      `INSERT INTO campaign_leads (
         inquiry_id, business_name, campaign_type, location, budget, final_amount,
         start_date, end_date, status, notes, assigned_to
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, inquiry_id, business_name, campaign_type, location, budget,
                 final_amount, start_date, end_date, status, notes, assigned_to,
                 created_at, updated_at`,
      [
        campaign.inquiry_id ?? null,
        campaign.business_name || inquiry?.business,
        campaign.campaign_type ?? null,
        campaign.location ?? null,
        campaign.budget ?? null,
        campaign.final_amount ?? null,
        campaign.start_date ?? null,
        campaign.end_date ?? null,
        campaign.status,
        campaign.notes ?? null,
        campaign.assigned_to ?? null
      ]
    );
    const createdLead = result.rows[0];
    await client.query(
      `INSERT INTO campaign_events (campaign_lead_id, event_type, event_note, created_by)
       VALUES ($1, 'note', 'Campaign lead created.', $2)`,
      [createdLead.id, req.user.id]
    );

    if (campaign.mark_inquiry_won && inquiry.status !== "won") {
      await client.query(
        "UPDATE inquiries SET status = 'won' WHERE id = $1",
        [inquiry.id]
      );
      await client.query(
        `INSERT INTO inquiry_events (inquiry_id, event_type, event_note, created_by)
         VALUES ($1, 'status_change', 'Status changed to won when creating a campaign lead.', $2)`,
        [inquiry.id, req.user.id]
      );
    }

    await client.query("COMMIT");
    transactionOpen = false;
    let customerNotification = { sent: false, skipped: true, reason: "customer_phone_missing", whatsapp: null };
    if (inquiry?.phone) {
      try {
        customerNotification = await sendCampaignGreeting(createdLead, inquiry);
      } catch (notificationError) {
        console.error("Customer campaign greeting failed.", notificationError.code || "WHATSAPP_FAILED");
        customerNotification = { sent: false, skipped: true, reason: "notification_failed", whatsapp: null };
      }
    }
    return res.status(201).json({ ok: true, campaign_lead: createdLead, customer_notification: customerNotification });
  } catch (error) {
    if (client && transactionOpen) await rollback(client);
    if (error.code === "23505" && campaign.inquiry_id != null) {
      return res.status(409).json({
        ok: false,
        error: "This inquiry has already been converted to a campaign lead."
      });
    }
    return next(error);
  } finally {
    if (client) client.release();
  }
}

/**
 * Lists campaign leads with status/search filters and pagination.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function listCampaignLeads(req, res, next) {
  const filters = req.validated.query;
  const { where, values } = buildCampaignFilters(filters);
  const orderBy = campaignSortColumns[filters.sort];
  const offset = (filters.page - 1) * filters.limit;
  try {
    const [countResult, listResult] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total FROM campaign_leads c ${where}`, values),
      query(
        `SELECT c.id, c.inquiry_id, c.business_name, c.campaign_type, c.location, c.budget,
                c.final_amount, c.start_date, c.end_date, c.status, c.notes, c.assigned_to,
                au.name AS assigned_to_name, c.created_at, c.updated_at
         FROM campaign_leads c
         LEFT JOIN admin_users au ON au.id = c.assigned_to
         ${where}
         ORDER BY ${orderBy} ${filters.direction.toUpperCase()}, c.id DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, filters.limit, offset]
      )
    ]);
    const total = countResult.rows[0].total;
    return res.status(200).json({
      ok: true,
      campaign_leads: listResult.rows,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        total_pages: Math.ceil(total / filters.limit)
      }
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Returns a campaign lead, its event history, and its linked inquiry summary.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function getCampaignLead(req, res, next) {
  const campaignId = req.validated.params.id;
  try {
    const [campaignResult, eventsResult] = await Promise.all([
      query(
        `SELECT c.*, au.name AS assigned_to_name
         FROM campaign_leads c
         LEFT JOIN admin_users au ON au.id = c.assigned_to
         WHERE c.id = $1`,
        [campaignId]
      ),
      query(
        `SELECT e.id, e.event_type, e.event_note, e.event_date, e.created_by,
                au.name AS created_by_name
         FROM campaign_events e
         LEFT JOIN admin_users au ON au.id = e.created_by
         WHERE e.campaign_lead_id = $1
         ORDER BY e.event_date DESC, e.id DESC`,
        [campaignId]
      )
    ]);
    const campaignLead = campaignResult.rows[0];
    if (!campaignLead) return res.status(404).json({ ok: false, error: "Campaign lead not found." });
    let inquiry = null;
    if (campaignLead.inquiry_id != null) {
      const inquiryResult = await query(
        `SELECT id, name, business, email, phone, service, status, source
         FROM inquiries
         WHERE id = $1`,
        [campaignLead.inquiry_id]
      );
      inquiry = inquiryResult.rows[0] || null;
    }
    return res.status(200).json({
      ok: true,
      campaign_lead: campaignLead,
      inquiry,
      events: eventsResult.rows
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Updates editable campaign details after checking assignee and date consistency.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function updateCampaignLead(req, res, next) {
  const campaignId = req.validated.params.id;
  const changes = req.validated.body;
  let client;
  let transactionOpen = false;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    transactionOpen = true;
    const currentResult = await client.query(
      `SELECT id, start_date, end_date
       FROM campaign_leads
       WHERE id = $1
       FOR UPDATE`,
      [campaignId]
    );
    const current = currentResult.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      return res.status(404).json({ ok: false, error: "Campaign lead not found." });
    }

    const startDate = Object.hasOwn(changes, "start_date") ? changes.start_date : current.start_date;
    const endDate = Object.hasOwn(changes, "end_date") ? changes.end_date : current.end_date;
    if (startDate && endDate && new Date(endDate) < new Date(startDate)) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      return res.status(400).json({ ok: false, error: "The end date must be on or after the start date." });
    }
    if (Object.hasOwn(changes, "assigned_to") && changes.assigned_to != null) {
      const assigneeResult = await activeAssignee(client, changes.assigned_to);
      if (assigneeResult.error) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        return res.status(400).json({ ok: false, error: assigneeResult.error });
      }
    }

    const columnMap = {
      business_name: "business_name",
      campaign_type: "campaign_type",
      location: "location",
      budget: "budget",
      final_amount: "final_amount",
      start_date: "start_date",
      end_date: "end_date",
      status: "status",
      notes: "notes",
      assigned_to: "assigned_to"
    };
    const values = [campaignId];
    const assignments = [];
    for (const [key, column] of Object.entries(columnMap)) {
      if (Object.hasOwn(changes, key)) {
        values.push(changes[key]);
        assignments.push(`${column} = $${values.length}`);
      }
    }
    const result = await client.query(
      `UPDATE campaign_leads
       SET ${assignments.join(", ")}
       WHERE id = $1
       RETURNING id, inquiry_id, business_name, campaign_type, location, budget, final_amount,
                 start_date, end_date, status, notes, assigned_to, created_at, updated_at`,
      values
    );
    await client.query("COMMIT");
    transactionOpen = false;
    return res.status(200).json({ ok: true, campaign_lead: result.rows[0] });
  } catch (error) {
    if (client && transactionOpen) await rollback(client);
    return next(error);
  } finally {
    if (client) client.release();
  }
}

/**
 * Adds a campaign event to its timeline.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function createCampaignEvent(req, res, next) {
  const campaignId = req.validated.params.id;
  const { event_type: eventType, event_note: eventNote } = req.validated.body;
  try {
    const result = await query(
      `INSERT INTO campaign_events (campaign_lead_id, event_type, event_note, created_by)
       SELECT id, $2, $3, $4
       FROM campaign_leads
       WHERE id = $1
       RETURNING id, campaign_lead_id, event_type, event_note, created_by, event_date`,
      [campaignId, eventType, eventNote || null, req.user.id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ ok: false, error: "Campaign lead not found." });
    }
    return res.status(201).json({ ok: true, event: result.rows[0] });
  } catch (error) {
    return next(error);
  }
}
