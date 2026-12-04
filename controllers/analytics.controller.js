import { query } from "../config/database.js";
import { serializeCsv } from "../utils/csv.js";

function getDeviceType(userAgent = "") {
  if (/ipad|tablet|playbook|silk/i.test(userAgent)) return "tablet";
  if (/android/i.test(userAgent) && !/mobile/i.test(userAgent)) return "tablet";
  if (/mobile|iphone|ipod|android/i.test(userAgent)) return "mobile";
  return userAgent ? "desktop" : "unknown";
}

/**
 * Stores an allowlisted, privacy-minimized website event.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function createAnalyticsEvent(req, res, next) {
  const event = req.validated.body;
  const deviceType = getDeviceType(req.get("user-agent") || "");

  try {
    await query(
      `INSERT INTO site_analytics (
         page_path, event_type, referrer, device_type, ip_address, user_agent
       )
       VALUES ($1, $2, $3, $4, NULL, NULL)`,
      [event.page_path, event.event_type, event.referrer || null, deviceType]
    );
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
}

/**
 * Returns all-time inquiry totals and counts for every workflow status.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function getAnalyticsSummary(_req, res, next) {
  try {
    const result = await query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'new')::int AS new,
              COUNT(*) FILTER (WHERE status = 'contacted')::int AS contacted,
              COUNT(*) FILTER (WHERE status = 'quoted')::int AS quoted,
              COUNT(*) FILTER (WHERE status = 'won')::int AS won,
              COUNT(*) FILTER (WHERE status = 'closed')::int AS closed
       FROM inquiries`
    );
    const counts = result.rows[0];
    return res.status(200).json({
      ok: true,
      summary: {
        ...counts,
        conversion_rate: counts.total
          ? Number(((counts.won / counts.total) * 100).toFixed(1))
          : 0
      }
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Returns zero-filled inquiry counts for each of the previous 30 calendar days.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function getAnalyticsTimeseries(_req, res, next) {
  try {
    const result = await query(
      `WITH days AS (
         SELECT generate_series(
           CURRENT_DATE - INTERVAL '29 days',
           CURRENT_DATE,
           INTERVAL '1 day'
         )::date AS day
       )
       SELECT days.day::text AS date,
              COUNT(i.id)::int AS total,
              COUNT(i.id) FILTER (WHERE i.status = 'new')::int AS new,
              COUNT(i.id) FILTER (WHERE i.status = 'contacted')::int AS contacted,
              COUNT(i.id) FILTER (WHERE i.status = 'quoted')::int AS quoted,
              COUNT(i.id) FILTER (WHERE i.status = 'won')::int AS won,
              COUNT(i.id) FILTER (WHERE i.status = 'closed')::int AS closed
       FROM days
       LEFT JOIN inquiries i
         ON i.created_at >= days.day
        AND i.created_at < days.day + INTERVAL '1 day'
       GROUP BY days.day
       ORDER BY days.day`
    );
    return res.status(200).json({ ok: true, timeseries: result.rows });
  } catch (error) {
    return next(error);
  }
}

/**
 * Returns inquiry totals grouped by service.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function getAnalyticsServices(_req, res, next) {
  try {
    const result = await query(
      `SELECT service, COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE status = 'won')::int AS won
       FROM inquiries
       GROUP BY service
       ORDER BY count DESC, service ASC`
    );
    return res.status(200).json({ ok: true, services: result.rows });
  } catch (error) {
    return next(error);
  }
}

/**
 * Returns inquiry totals grouped by lead source.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function getAnalyticsSources(_req, res, next) {
  try {
    const result = await query(
      `SELECT source, COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE status = 'won')::int AS won
       FROM inquiries
       GROUP BY source
       ORDER BY count DESC, source ASC`
    );
    return res.status(200).json({ ok: true, sources: result.rows });
  } catch (error) {
    return next(error);
  }
}

/**
 * Returns campaign totals by status, including finalized campaign amounts.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function getAnalyticsCampaigns(_req, res, next) {
  try {
    const result = await query(
      `WITH statuses(status) AS (
         VALUES ('new'), ('planned'), ('active'), ('completed'), ('cancelled'), ('lost')
       )
       SELECT statuses.status,
              COUNT(c.id)::int AS count,
              COALESCE(SUM(c.final_amount), 0)::numeric(14, 2) AS final_amount
       FROM statuses
       LEFT JOIN campaign_leads c ON c.status = statuses.status
       GROUP BY statuses.status
       ORDER BY CASE statuses.status
         WHEN 'new' THEN 1 WHEN 'planned' THEN 2 WHEN 'active' THEN 3
         WHEN 'completed' THEN 4 WHEN 'cancelled' THEN 5 ELSE 6
       END`
    );
    return res.status(200).json({ ok: true, campaigns: result.rows });
  } catch (error) {
    return next(error);
  }
}

/**
 * Returns the most frequently used campaign locations.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function getAnalyticsLocations(_req, res, next) {
  try {
    const result = await query(
      `SELECT location, COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE status IN ('active', 'completed'))::int AS active_or_completed
       FROM campaign_leads
       WHERE location IS NOT NULL AND BTRIM(location) <> ''
       GROUP BY location
       ORDER BY count DESC, location ASC
       LIMIT 10`
    );
    return res.status(200).json({ ok: true, locations: result.rows });
  } catch (error) {
    return next(error);
  }
}

/**
 * Returns 30-day public-site traffic, CTA, contact, and form-conversion totals.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function getAnalyticsSite(_req, res, next) {
  try {
    const [totalsResult, pagesResult] = await Promise.all([
      query(
        `SELECT COUNT(*) FILTER (WHERE event_type = 'page_view')::int AS page_views,
                COUNT(*) FILTER (WHERE event_type = 'cta_click')::int AS cta_clicks,
                COUNT(*) FILTER (WHERE event_type = 'phone_click')::int AS phone_clicks,
                COUNT(*) FILTER (WHERE event_type = 'whatsapp_click')::int AS whatsapp_clicks,
                COUNT(*) FILTER (WHERE event_type = 'email_click')::int AS email_clicks,
                COUNT(*) FILTER (WHERE event_type = 'form_submit_success')::int AS form_submissions
         FROM site_analytics
         WHERE created_at >= CURRENT_DATE - INTERVAL '29 days'
           AND created_at < CURRENT_DATE + INTERVAL '1 day'`
      ),
      query(
        `SELECT page_path, COUNT(*) FILTER (WHERE event_type = 'page_view')::int AS page_views,
                COUNT(*) FILTER (WHERE event_type = 'cta_click')::int AS cta_clicks
         FROM site_analytics
         WHERE created_at >= CURRENT_DATE - INTERVAL '29 days'
           AND created_at < CURRENT_DATE + INTERVAL '1 day'
         GROUP BY page_path
         ORDER BY page_views DESC, cta_clicks DESC, page_path ASC
         LIMIT 10`
      )
    ]);
    const totals = totalsResult.rows[0];
    return res.status(200).json({
      ok: true,
      period_days: 30,
      site: {
        ...totals,
        form_conversion_rate: totals.page_views
          ? Number(((totals.form_submissions / totals.page_views) * 100).toFixed(1))
          : 0
      },
      top_pages: pagesResult.rows
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Exports aggregate inquiry, campaign, location, and site metrics as safe CSV.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function exportAnalyticsCsv(_req, res, next) {
  try {
    const [
      summaryResult,
      timeseriesResult,
      servicesResult,
      sourcesResult,
      campaignsResult,
      locationsResult,
      siteResult
    ] = await Promise.all([
      query(
        `SELECT status, COUNT(*)::int AS count
         FROM inquiries
         GROUP BY status
         ORDER BY status`
      ),
      query(
        `WITH days AS (
           SELECT generate_series(
             CURRENT_DATE - INTERVAL '29 days',
             CURRENT_DATE,
             INTERVAL '1 day'
           )::date AS day
         )
         SELECT days.day::text AS date, COUNT(i.id)::int AS count
         FROM days
         LEFT JOIN inquiries i
           ON i.created_at >= days.day
          AND i.created_at < days.day + INTERVAL '1 day'
         GROUP BY days.day
         ORDER BY days.day`
      ),
      query("SELECT service, COUNT(*)::int AS count FROM inquiries GROUP BY service ORDER BY count DESC, service"),
      query("SELECT source, COUNT(*)::int AS count FROM inquiries GROUP BY source ORDER BY count DESC, source"),
      query("SELECT status, COUNT(*)::int AS count FROM campaign_leads GROUP BY status ORDER BY status"),
      query(
        `SELECT location, COUNT(*)::int AS count
         FROM campaign_leads
         WHERE location IS NOT NULL AND BTRIM(location) <> ''
         GROUP BY location
         ORDER BY count DESC, location
         LIMIT 10`
      ),
      query(
        `SELECT COUNT(*) FILTER (WHERE event_type = 'page_view')::int AS page_views,
                COUNT(*) FILTER (WHERE event_type = 'cta_click')::int AS cta_clicks,
                COUNT(*) FILTER (WHERE event_type = 'phone_click')::int AS phone_clicks,
                COUNT(*) FILTER (WHERE event_type = 'whatsapp_click')::int AS whatsapp_clicks,
                COUNT(*) FILTER (WHERE event_type = 'form_submit_success')::int AS form_submissions
         FROM site_analytics
         WHERE created_at >= CURRENT_DATE - INTERVAL '29 days'
           AND created_at < CURRENT_DATE + INTERVAL '1 day'`
      )
    ]);

    const rows = [];
    for (const item of summaryResult.rows) rows.push({ section: "Inquiry status", metric: item.status, value: item.count });
    for (const item of timeseriesResult.rows) rows.push({ section: "Daily inquiries, last 30 days", metric: item.date, value: item.count });
    for (const item of servicesResult.rows) rows.push({ section: "Service", metric: item.service, value: item.count });
    for (const item of sourcesResult.rows) rows.push({ section: "Source", metric: item.source, value: item.count });
    for (const item of campaignsResult.rows) rows.push({ section: "Campaign status", metric: item.status, value: item.count });
    for (const item of locationsResult.rows) rows.push({ section: "Campaign location", metric: item.location, value: item.count });
    for (const [metric, value] of Object.entries(siteResult.rows[0])) {
      rows.push({ section: "Website, last 30 days", metric, value });
    }

    const date = new Date().toISOString().slice(0, 10);
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="odads-analytics-${date}.csv"`);
    return res.status(200).send(serializeCsv(rows, [
      { key: "section", header: "Section" },
      { key: "metric", header: "Metric" },
      { key: "value", header: "Value" }
    ]));
  } catch (error) {
    return next(error);
  }
}
