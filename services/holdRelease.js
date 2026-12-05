import { query } from "../config/database.js";

export async function releaseExpiredHolds() {
  const result = await query("UPDATE bookings SET status='cancelled',cancel_reason='hold_expired',cancelled_at=NOW(),deleted_at=NOW(),updated_at=NOW() WHERE status='pending' AND end_date < CURRENT_DATE AND deleted_at IS NULL RETURNING id");
  return { released: result.rowCount };
}
