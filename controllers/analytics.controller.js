import { query } from "../config/database.js";
import { serializeCsv } from "../utils/csv.js";
import { buildAnalyticsWorkbook } from "../utils/excel.js";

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
              COUNT(*) FILTER (WHERE status IN ('active', 'completed'))::int AS active_or_completed,
              COALESCE(SUM(final_amount) FILTER (WHERE status IN ('active', 'completed')), 0)::numeric(14, 2) AS revenue
       FROM campaign_leads
       WHERE location IS NOT NULL AND BTRIM(location) <> ''
       GROUP BY location
       ORDER BY revenue DESC, count DESC, location ASC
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

/**
 * Queries live campaign counts, revenue, profit, pending collections, and 6-month revenue series.
 */
export async function fetchCampaignOverviewData() {
  const [overviewResult, monthlyResult, byTypeResult] = await Promise.all([
    query(
      `SELECT COUNT(*)::int AS total_campaigns,
              COUNT(*) FILTER (WHERE status IN ('active', 'completed'))::int AS total_run,
              COUNT(*) FILTER (WHERE status = 'active')::int AS ongoing,
              COUNT(*) FILTER (WHERE status = 'planned')::int AS planned,
              COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
              COUNT(*) FILTER (WHERE status = 'new')::int AS new_leads,
              COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
              COUNT(*) FILTER (WHERE status = 'lost')::int AS lost,
              COUNT(*) FILTER (WHERE ended_reason = 'time_expired')::int AS auto_stopped_count,
              COUNT(*) FILTER (
                WHERE status = 'active'
                  AND (end_at IS NOT NULL OR end_date IS NOT NULL)
                  AND COALESCE(end_at, ((end_date + INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata')) <= NOW() + INTERVAL '3 days'
              )::int AS expiring_soon,
              COALESCE(SUM(final_amount) FILTER (WHERE status IN ('active', 'completed')), 0)::numeric(14, 2) AS total_revenue,
              COALESCE(SUM(cost_amount) FILTER (WHERE status IN ('active', 'completed')), 0)::numeric(14, 2) AS total_cost,
              COALESCE(SUM(paid_amount) FILTER (WHERE status IN ('active', 'completed')), 0)::numeric(14, 2) AS total_paid,
              COALESCE(SUM(final_amount) FILTER (WHERE status = 'planned'), 0)::numeric(14, 2) AS planned_pipeline_value,
              COALESCE(SUM(final_amount) FILTER (
                WHERE status IN ('active', 'completed')
                  AND date_trunc('month', COALESCE(start_date::timestamp, created_at AT TIME ZONE 'Asia/Kolkata'))
                    = date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata')
              ), 0)::numeric(14, 2) AS this_month_revenue
       FROM campaign_leads`
    ),
    query(
      `WITH months AS (
         SELECT generate_series(
           date_trunc('month', (NOW() AT TIME ZONE 'Asia/Kolkata')::date) - INTERVAL '5 months',
           date_trunc('month', (NOW() AT TIME ZONE 'Asia/Kolkata')::date),
           INTERVAL '1 month'
         )::date AS month_start
       )
       SELECT to_char(months.month_start, 'YYYY-MM') AS month,
              COUNT(c.id)::int AS campaigns,
              COALESCE(SUM(c.final_amount) FILTER (WHERE c.status IN ('active', 'completed')), 0)::numeric(14, 2) AS revenue,
              COALESCE(SUM(c.cost_amount) FILTER (WHERE c.status IN ('active', 'completed')), 0)::numeric(14, 2) AS cost
       FROM months
       LEFT JOIN campaign_leads c
         ON date_trunc('month', COALESCE(c.start_date::timestamp, c.created_at AT TIME ZONE 'Asia/Kolkata'))::date = months.month_start
       GROUP BY months.month_start
       ORDER BY months.month_start`
    ),
    query(
      `SELECT COALESCE(NULLIF(BTRIM(campaign_type), ''), 'Unspecified') AS campaign_type,
              COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE status IN ('active', 'completed'))::int AS run_count,
              COALESCE(SUM(final_amount) FILTER (WHERE status IN ('active', 'completed')), 0)::numeric(14, 2) AS revenue
       FROM campaign_leads
       GROUP BY 1
       ORDER BY revenue DESC, count DESC`
    )
  ]);

  const raw = overviewResult.rows[0];
  const totalRevenue = Number(raw.total_revenue || 0);
  const totalCost = Number(raw.total_cost || 0);
  const totalPaid = Number(raw.total_paid || 0);

  return {
    overview: {
      ...raw,
      total_revenue: totalRevenue,
      total_cost: totalCost,
      net_profit: Number((totalRevenue - totalCost).toFixed(2)),
      total_paid: totalPaid,
      pending_collection: Number(Math.max(totalRevenue - totalPaid, 0).toFixed(2)),
      planned_pipeline_value: Number(raw.planned_pipeline_value || 0),
      this_month_revenue: Number(raw.this_month_revenue || 0)
    },
    monthly_revenue: monthlyResult.rows.map((row) => ({
      ...row,
      revenue: Number(row.revenue || 0),
      cost: Number(row.cost || 0)
    })),
    revenue_by_type: byTypeResult.rows.map((row) => ({
      ...row,
      revenue: Number(row.revenue || 0)
    }))
  };
}

/**
 * Returns campaign counts, revenue, profit, pending collections, and monthly trend.
 */
export async function getAnalyticsCampaignOverview(_req, res, next) {
  try {
    const data = await fetchCampaignOverviewData();
    return res.status(200).json({ ok: true, ...data });
  } catch (error) {
    return next(error);
  }
}

/**
 * Computes pipeline diagnostics, 30-day revenue forecast, renewal candidates, and improvement tips.
 */
export async function fetchInsightsData() {
  const [
    funnelResult,
    closedReasonsResult,
    forecastResult,
    expiringResult,
    reengageResult,
    servicePerfResult,
    overviewData
  ] = await Promise.all([
    query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'contacted')::int AS contacted,
              COUNT(*) FILTER (WHERE status = 'quoted')::int AS quoted,
              COUNT(*) FILTER (WHERE status = 'won')::int AS won,
              COUNT(*) FILTER (WHERE status = 'closed')::int AS closed,
              COUNT(*) FILTER (
                WHERE status IN ('new', 'contacted', 'quoted')
                  AND last_activity_at < NOW() - INTERVAL '3 days'
              )::int AS overdue_followups,
              COALESCE(
                ROUND(AVG(EXTRACT(EPOCH FROM (first_contacted_at - created_at)) / 3600.0)
                  FILTER (WHERE first_contacted_at IS NOT NULL AND first_contacted_at >= created_at), 1),
                0
              )::float AS avg_response_hours
       FROM inquiries`
    ),
    query(
      `SELECT COALESCE(closed_reason, 'unspecified') AS reason,
              COUNT(*)::int AS count
       FROM inquiries
       WHERE status = 'closed'
       GROUP BY 1
       ORDER BY count DESC`
    ),
    query(
      `SELECT COALESCE(SUM(final_amount) FILTER (
                WHERE status IN ('active', 'planned')
                  AND (start_date IS NULL OR start_date <= CURRENT_DATE + 30)
              ), 0)::numeric(14, 2) AS confirmed_revenue,
              COALESCE(AVG(final_amount) FILTER (
                WHERE status IN ('active', 'completed') AND final_amount > 0
              ), 0)::numeric(14, 2) AS avg_deal_size
       FROM campaign_leads`
    ),
    query(
      `SELECT id, business_name, campaign_type, location, end_date, end_at, final_amount, auto_stop
       FROM campaign_leads
       WHERE status = 'active'
         AND (end_at IS NOT NULL OR end_date IS NOT NULL)
         AND COALESCE(end_at, ((end_date + INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata')) <= NOW() + INTERVAL '7 days'
       ORDER BY COALESCE(end_at, ((end_date + INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata')) ASC
       LIMIT 10`
    ),
    query(
      `SELECT c.id, c.business_name, c.campaign_type, c.location, c.end_date, c.final_amount
       FROM campaign_leads c
       WHERE c.status = 'completed'
         AND c.end_date IS NOT NULL
         AND c.end_date <= CURRENT_DATE - 30
         AND NOT EXISTS (
           SELECT 1 FROM campaign_leads newer
           WHERE LOWER(newer.business_name) = LOWER(c.business_name)
             AND newer.status IN ('active', 'planned', 'new')
         )
       ORDER BY c.final_amount DESC NULLS LAST, c.end_date DESC
       LIMIT 6`
    ),
    query(
      `SELECT service,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'won')::int AS won
       FROM inquiries
       GROUP BY service
       HAVING COUNT(*) >= 2
       ORDER BY (COUNT(*) FILTER (WHERE status = 'won')::float / NULLIF(COUNT(*), 0)) ASC`
    ),
    fetchCampaignOverviewData()
  ]);

  const funnel = funnelResult.rows[0];
  const winRate = funnel.total > 0 ? Number(((funnel.won / funnel.total) * 100).toFixed(1)) : 0;
  const avgDealSize = Number(forecastResult.rows[0].avg_deal_size || 0);
  const confirmedRevenue = Number(forecastResult.rows[0].confirmed_revenue || 0);
  const projectedPipelineRevenue = Number((funnel.quoted * (winRate / 100) * avgDealSize).toFixed(2));
  const totalExpectedRevenue = Number((confirmedRevenue + projectedPipelineRevenue).toFixed(2));

  const recommendations = [];
  if (funnel.avg_response_hours > 4) {
    recommendations.push({
      severity: "high",
      title: `Slow lead response (${funnel.avg_response_hours}h average)`,
      detail: "Faster callbacks or WhatsApp replies within 1–2 hours significantly increase campaign win rates.",
      action_label: "Review new inquiries",
      action_link: "/admin/inquiries?status=new"
    });
  }
  if (funnel.overdue_followups > 0) {
    recommendations.push({
      severity: "high",
      title: `${funnel.overdue_followups} open inquiry follow-ups overdue (3+ days)`,
      detail: "Prospects go cold quickly. Prioritize quoted and contacted leads on the dashboard queue.",
      action_label: "Open follow-ups",
      action_link: "/admin/dashboard"
    });
  }
  if (expiringResult.rows.length > 0) {
    recommendations.push({
      severity: "medium",
      title: `${expiringResult.rows.length} active campaign(s) ending within 7 days`,
      detail: "Pitch a renewal or route extension before their auto-stop timer finishes.",
      action_label: "View active campaigns",
      action_link: "/admin/campaigns?status=active"
    });
  }
  if (overviewData.overview.pending_collection > 0) {
    recommendations.push({
      severity: "medium",
      title: `₹${overviewData.overview.pending_collection.toLocaleString("en-IN")} pending payment collection`,
      detail: "Record partial or full payments inside campaign records to keep cashflow accurate.",
      action_label: "Review campaigns",
      action_link: "/admin/campaigns"
    });
  }
  const topClosed = closedReasonsResult.rows[0];
  if (topClosed && topClosed.count > 0) {
    const reasonTips = {
      price_too_high: "Most lost leads cite pricing—consider offering a lower-entry 7-day auto or cycle starter pack.",
      no_response: "Most lost leads went silent—try sending visual mockups on WhatsApp right after the first call.",
      chose_competitor: "Competitor losses lead—highlight local route proof-of-play photos in quotes.",
      timing: "Timing is the top objection—schedule reminder follow-ups ahead of local festival seasons."
    };
    recommendations.push({
      severity: "info",
      title: `Top lost-deal reason: ${topClosed.reason.replaceAll("_", " ")} (${topClosed.count})`,
      detail: reasonTips[topClosed.reason] || "Review closed notes to spot recurring pricing or placement objections.",
      action_label: "View closed inquiries",
      action_link: "/admin/inquiries?status=closed"
    });
  }
  const weakestService = servicePerfResult.rows[0];
  if (weakestService && weakestService.total >= 3) {
    const rate = Math.round((weakestService.won / weakestService.total) * 100);
    if (rate < 30) {
      recommendations.push({
        severity: "info",
        title: `Low conversion on "${weakestService.service}" (${rate}%)`,
        detail: `${weakestService.won} won out of ${weakestService.total} inquiries. Review quote templates or turnaround speed for this service.`,
        action_label: "Inspect inquiries",
        action_link: "/admin/inquiries"
      });
    }
  }
  if (recommendations.length === 0) {
    recommendations.push({
      severity: "ok",
      title: "Pipeline and campaigns look healthy",
      detail: "Add final revenue, expenses, and campaign dates to unlock deeper forecasting and margin insights.",
      action_label: "Manage campaigns",
      action_link: "/admin/campaigns"
    });
  }

  return {
    funnel: {
      ...funnel,
      win_rate: winRate
    },
    closed_reasons: closedReasonsResult.rows,
    forecast: {
      confirmed_revenue: confirmedRevenue,
      projected_pipeline_revenue: projectedPipelineRevenue,
      total_expected_revenue: totalExpectedRevenue,
      avg_deal_size: avgDealSize,
      quoted_open_count: funnel.quoted
    },
    expiring_campaigns: expiringResult.rows,
    reengagement_candidates: reengageResult.rows,
    recommendations
  };
}

/**
 * Returns predictive insights, pipeline bottlenecks, and renewal opportunities.
 */
export async function getAnalyticsInsights(_req, res, next) {
  try {
    const insights = await fetchInsightsData();
    return res.status(200).json({ ok: true, ...insights });
  } catch (error) {
    return next(error);
  }
}

/**
 * Exports analytics, revenue forecast, and improvement insights as an Excel (.xlsx) workbook.
 */
export async function exportAnalyticsExcel(_req, res, next) {
  try {
    const [overviewData, insights, locationsResult, servicesResult] = await Promise.all([
      fetchCampaignOverviewData(),
      fetchInsightsData(),
      query(
        `SELECT location, COUNT(*)::int AS count,
                COUNT(*) FILTER (WHERE status IN ('active', 'completed'))::int AS active_or_completed,
                COALESCE(SUM(final_amount) FILTER (WHERE status IN ('active', 'completed')), 0)::numeric(14, 2) AS revenue
         FROM campaign_leads
         WHERE location IS NOT NULL AND BTRIM(location) <> ''
         GROUP BY location
         ORDER BY revenue DESC, count DESC
         LIMIT 25`
      ),
      query(
        `SELECT service, COUNT(*)::int AS count,
                COUNT(*) FILTER (WHERE status = 'won')::int AS won
         FROM inquiries
         GROUP BY service
         ORDER BY count DESC`
      )
    ]);

    const buffer = await buildAnalyticsWorkbook({
      overview: overviewData.overview,
      monthlyRevenue: overviewData.monthly_revenue,
      insights,
      locations: locationsResult.rows,
      services: servicesResult.rows
    });
    const date = new Date().toISOString().slice(0, 10);
    res.set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.set("Content-Disposition", `attachment; filename="odads-analytics-${date}.xlsx"`);
    return res.status(200).send(buffer);
  } catch (error) {
    return next(error);
  }
}
