import { createHash, randomBytes } from "node:crypto";
import { pool, query } from "../config/database.js";
import { issueAdminSession } from "./admin.controller.js";
import { hashPassword } from "../utils/password.js";
import { sendInviteNotification } from "../utils/email.js";

const INVALID_INVITE = "This invite link is not valid.";

function tokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

function audit(client, eventType, req, actorId, email, details) {
  return client.query(
    `INSERT INTO login_audit (event_type, actor_id, email, ip_address, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [eventType, actorId || null, email || null, req.ip || null, details || null]
  );
}

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, role: user.role, is_active: user.is_active };
}

async function createUserAndSession(req, res, values, eventType) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `INSERT INTO admin_users (email, password_hash, name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, name, role, is_active, created_at`,
      values
    );
    const user = result.rows[0];
    await audit(client, eventType, req, user.id, user.email, "Admin account created.");
    await client.query("COMMIT");
    issueAdminSession(res, user);
    return user;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function firstTimeSetup(req, res, next) {
  const { name, email, password } = req.validated.body;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["odads-first-time-setup"]);
    const count = await client.query("SELECT COUNT(*)::int AS count FROM admin_users");
    if (count.rows[0].count > 0) {
      await client.query("ROLLBACK");
      return res.status(403).json({ ok: false, error: "First-time setup is no longer available." });
    }
    const passwordHash = await hashPassword(password);
    const result = await client.query(
      `INSERT INTO admin_users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'admin')
       RETURNING id, email, name, role, is_active, created_at`,
      [email, passwordHash, name]
    );
    const user = result.rows[0];
    await audit(client, "first_time_setup", req, user.id, user.email, "First admin account created.");
    await client.query("COMMIT");
    issueAdminSession(res, user);
    return res.status(201).json({ ok: true, user: publicUser(user) });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    return next(error);
  } finally {
    client.release();
  }
}

export async function invitePreview(req, res, next) {
  const { token } = req.validated.query;
  try {
    const result = await query(
      `SELECT email, role FROM admin_invites
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()`,
      [tokenHash(token)]
    );
    if (!result.rows[0]) return res.status(400).json({ ok: false, error: INVALID_INVITE });
    return res.status(200).json({ ok: true, invite: result.rows[0] });
  } catch (error) {
    return next(error);
  }
}

export async function signup(req, res, next) {
  const { token, name, password } = req.validated.body;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const inviteResult = await client.query(
      `SELECT id, email, role FROM admin_invites
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       FOR UPDATE`,
      [tokenHash(token)]
    );
    const invite = inviteResult.rows[0];
    if (!invite) {
      await client.query("ROLLBACK");
      return res.status(400).json({ ok: false, error: INVALID_INVITE });
    }
    const existing = await client.query(
      "SELECT id FROM admin_users WHERE email = $1 AND is_active = TRUE",
      [invite.email]
    );
    if (existing.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(409).json({ ok: false, error: "An active account already exists for this email." });
    }
    const passwordHash = await hashPassword(password);
    const userResult = await client.query(
      `INSERT INTO admin_users (email, password_hash, name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, name, role, is_active, created_at`,
      [invite.email, passwordHash, name, invite.role]
    );
    const user = userResult.rows[0];
    await client.query("UPDATE admin_invites SET used_at = NOW() WHERE id = $1", [invite.id]);
    await audit(client, "invite_signup", req, user.id, user.email, `Invite ${invite.id} redeemed.`);
    await client.query("COMMIT");
    issueAdminSession(res, user);
    return res.status(201).json({ ok: true, user: publicUser(user) });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    if (error.code === "23505") return res.status(409).json({ ok: false, error: "An account already exists for this email." });
    return next(error);
  } finally {
    client.release();
  }
}

function inviteUrl(token) {
  const baseUrl = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, "");
  return `${baseUrl}/admin/signup?token=${encodeURIComponent(token)}`;
}

async function issueInvite(req, email, role, oldInviteId = null) {
  const token = randomBytes(32).toString("base64url");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query("SELECT id FROM admin_users WHERE email = $1 AND is_active = TRUE", [email]);
    if (existing.rows[0]) {
      await client.query("ROLLBACK");
      return { conflict: true };
    }
    if (oldInviteId) {
      await client.query("UPDATE admin_invites SET used_at = NOW() WHERE id = $1 AND used_at IS NULL", [oldInviteId]);
    } else {
      await client.query("UPDATE admin_invites SET used_at = NOW() WHERE email = $1 AND used_at IS NULL", [email]);
    }
    const result = await client.query(
      `INSERT INTO admin_invites (email, role, token_hash, invited_by, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '48 hours')
       RETURNING id, email, role, expires_at, created_at`,
      [email, role, tokenHash(token), req.user.id]
    );
    await audit(client, oldInviteId ? "invite_resent" : "invite_created", req, req.user.id, email, "Admin invite issued.");
    await client.query("COMMIT");
    return { invite: result.rows[0], token, link: inviteUrl(token) };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

export async function createInvite(req, res, next) {
  try {
    const result = await issueInvite(req, req.validated.body.email, req.validated.body.role);
    if (result.conflict) return res.status(409).json({ ok: false, error: "An active account already exists for this email." });
    void sendInviteNotification(result.invite, result.link).catch((error) => console.error("Invite email failed.", error.code || "UNKNOWN"));
    return res.status(201).json({ ok: true, invite: result.invite, invite_link: result.link, whatsapp_link: `https://wa.me/?text=${encodeURIComponent(`Join OD ADS Campaign Desk: ${result.link}`)}` });
  } catch (error) { return next(error); }
}

export async function listInvites(_req, res, next) {
  try {
    const result = await query(
      `SELECT i.id, i.email, i.role, i.expires_at, i.created_at, au.name AS invited_by_name
       FROM admin_invites i LEFT JOIN admin_users au ON au.id = i.invited_by
       WHERE i.used_at IS NULL AND i.expires_at > NOW()
       ORDER BY i.created_at DESC`
    );
    return res.status(200).json({ ok: true, invites: result.rows });
  } catch (error) { return next(error); }
}

export async function revokeInvite(req, res, next) {
  try {
    const result = await query("UPDATE admin_invites SET used_at = NOW() WHERE id = $1 AND used_at IS NULL RETURNING id", [req.validated.params.id]);
    if (!result.rows[0]) return res.status(404).json({ ok: false, error: "Invite not found." });
    await query("INSERT INTO login_audit (event_type, actor_id, details) VALUES ('invite_revoked', $1, $2)", [req.user.id, `Invite ${req.validated.params.id} revoked.`]);
    return res.status(200).json({ ok: true });
  } catch (error) { return next(error); }
}

export async function resendInvite(req, res, next) {
  try {
    const current = await query("SELECT email, role FROM admin_invites WHERE id = $1 AND used_at IS NULL AND expires_at > NOW()", [req.validated.params.id]);
    if (!current.rows[0]) return res.status(404).json({ ok: false, error: "Invite not found." });
    const result = await issueInvite(req, current.rows[0].email, current.rows[0].role, req.validated.params.id);
    if (result.conflict) return res.status(409).json({ ok: false, error: "An active account already exists for this email." });
    void sendInviteNotification(result.invite, result.link).catch((error) => console.error("Invite email failed.", error.code || "UNKNOWN"));
    return res.status(201).json({ ok: true, invite: result.invite, invite_link: result.link, whatsapp_link: `https://wa.me/?text=${encodeURIComponent(`Join OD ADS Campaign Desk: ${result.link}`)}` });
  } catch (error) { return next(error); }
}
