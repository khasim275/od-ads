import { query } from "../config/database.js";

export async function getSetting(key, fallback = null) { const result = await query("SELECT value FROM app_settings WHERE key = $1", [key]); return result.rows[0]?.value ?? fallback; }
export async function getSettings(keys = []) { const result = await query(keys.length ? "SELECT key,value FROM app_settings WHERE key = ANY($1::text[])" : "SELECT key,value FROM app_settings", keys.length ? [keys] : []); return Object.fromEntries(result.rows.map((row) => [row.key, row.value])); }
export async function setSetting(key, value, actor = null) { await query("INSERT INTO app_settings (key,value,updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value=$2,updated_by=$3,updated_at=NOW()", [key, String(value), actor]); }
export function gstMapping(percent) { const value = Number(percent); return Number.isFinite(value) && value >= 0 && value <= 28 ? value : 0; }
