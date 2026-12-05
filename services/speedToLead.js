import { query } from "../config/database.js";

export async function recordSpeedAlert(inquiryId, actor = "system") {
  const result = await query("UPDATE inquiries SET last_activity_at = COALESCE(last_activity_at, NOW()) WHERE id = $1 AND first_contacted_at IS NULL RETURNING id", [inquiryId]);
  if (!result.rowCount) return false;
  await query("INSERT INTO audit_log (entity,entity_id,action,actor,after_json) VALUES ('inquiry',$1,'speed_alert',$2,$3)", [String(inquiryId), actor, JSON.stringify({ inquiry_id: inquiryId })]);
  return true;
}
