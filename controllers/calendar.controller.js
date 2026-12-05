import { timingSafeEqual } from "node:crypto";
import { query } from "../config/database.js";

function tokenMatches(received) {
  const configured = process.env.CALENDAR_TOKEN || "";
  const actual = Buffer.from(String(received || ""));
  const expected = Buffer.from(configured);
  return actual.length > 0 && actual.length === expected.length && timingSafeEqual(actual, expected);
}

function escapeIcs(value) { return String(value || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
function dateStamp(value) { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z") : null; }

export async function getCalendar(req, res, next) {
  if (!tokenMatches(req.params.token)) return res.status(404).type("text").send("Not found.");
  try {
    const result = await query(
      `SELECT b.id,b.start_date,b.end_date,b.status,c.business_name,c.campaign_type,c.location
         FROM bookings b LEFT JOIN campaign_leads c ON c.id=b.campaign_lead_id
        WHERE b.status='confirmed' AND b.deleted_at IS NULL ORDER BY b.start_date,b.id`
    );
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//OD ADS//Campaign Desk//EN"];
    for (const booking of result.rows) {
      const start = dateStamp(`${booking.start_date}T00:00:00Z`);
      const end = dateStamp(`${booking.end_date}T23:59:59Z`);
      if (!start || !end) continue;
      lines.push("BEGIN:VEVENT", `UID:odads-booking-${booking.id}@od-ads`, `DTSTAMP:${dateStamp(new Date())}`, `DTSTART:${start}`, `DTEND:${end}`, `SUMMARY:${escapeIcs(booking.business_name || booking.campaign_type || "OD ADS booking")}`, `LOCATION:${escapeIcs(booking.location || "OD ADS")}`, "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    return res.type("text/calendar; charset=utf-8").set("Cache-Control", "no-store").send(lines.join("\r\n"));
  } catch (error) { return next(error); }
}
