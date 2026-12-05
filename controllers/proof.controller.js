import { query } from "../config/database.js";

export async function getPublicProof(req, res) {
  const result = await query(
    `SELECT c.id, c.business_name, c.phone_normalized, c.public_token,
            p.id AS photo_id, p.file_path, p.caption, p.created_at,
            COALESCE(NULLIF(c.location, ''), 'Campaign location') AS group_name
       FROM campaign_leads c
       LEFT JOIN campaign_photos p ON p.campaign_lead_id = c.id
      WHERE c.public_token = $1 AND c.deleted_at IS NULL
      ORDER BY group_name, p.created_at DESC`,
    [req.params.token]
  );
  if (!result.rows.length) return res.status(404).json({ ok: false, error: "Proof is not available." });
  const first = result.rows[0];
  const groups = new Map();
  for (const row of result.rows) {
    if (!groups.has(row.group_name)) groups.set(row.group_name, []);
    if (row.photo_id) groups.get(row.group_name).push({ id: row.photo_id, file_path: row.file_path, caption: row.caption, created_at: row.created_at });
  }
  return res.json({ ok: true, campaign: { title: first.business_name || "OD ADS campaign proof", name: first.business_name, phone: first.phone_normalized }, groups: [...groups].map(([name, photos]) => ({ name, photos })) });
}
