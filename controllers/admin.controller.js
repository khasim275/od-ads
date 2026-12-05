import bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { pool, query } from "../config/database.js";
import { ADMIN_TOKEN_COOKIE } from "../middleware/auth.js";
import { notifyAdmin } from "../services/alerts.js";

const BCRYPT_COST = 12;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(randomBytes(32).toString("hex"), BCRYPT_COST);

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    is_active: user.is_active,
    created_at: user.created_at
  };
}

export function adminCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 8 * 60 * 60 * 1000
  };
}

export function issueAdminSession(res, user) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured.");
  const token = jwt.sign({}, secret, {
    algorithm: "HS256",
    subject: String(user.id),
    expiresIn: "8h"
  });
  res.cookie(ADMIN_TOKEN_COOKIE, token, adminCookieOptions());
}

/**
 * Authenticates an admin and issues an eight-hour httpOnly JWT cookie.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function loginAdmin(req, res, next) {
  const { email, password } = req.validated.body;
  try {
    const result = await query(
      `SELECT id, email, name, password_hash, role, is_active, created_at
       FROM admin_users
       WHERE email = $1`,
      [email]
    );
    const user = result.rows[0];
    const passwordMatches = await bcrypt.compare(
      password,
      user?.password_hash || DUMMY_PASSWORD_HASH
    );
    if (!user || !user.is_active || !passwordMatches) {
      return res.status(401).json({ ok: false, error: "Invalid email or password." });
    }

    issueAdminSession(res, user);
    return res.status(200).json({ ok: true, user: publicUser(user) });
  } catch (error) {
    return next(error);
  }
}

/**
 * Clears the authenticated admin's JWT cookie.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 */
export function logoutAdmin(_req, res) {
  const options = adminCookieOptions();
  delete options.maxAge;
  res.clearCookie(ADMIN_TOKEN_COOKIE, options);
  return res.status(200).json({ ok: true });
}

/**
 * Returns the authenticated admin's public profile.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 */
export function getCurrentAdmin(req, res) {
  return res.status(200).json({ ok: true, user: publicUser(req.user) });
}

/**
 * Lists admin and staff accounts without exposing password hashes.
 * @param {import("express").Request} _req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function listAdminUsers(_req, res, next) {
  try {
    const result = await query(
      `SELECT id, email, name, role, is_active, created_at
       FROM admin_users
       ORDER BY id ASC`
    );
    return res.status(200).json({ ok: true, users: result.rows });
  } catch (error) {
    return next(error);
  }
}

/**
 * Creates a staff or admin account with a bcrypt cost-12 password hash.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function createAdminUser(req, res, next) {
  const { email, name, password, role } = req.validated.body;
  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const result = await query(
      `INSERT INTO admin_users (email, password_hash, name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, name, role, is_active, created_at`,
      [email, passwordHash, name, role]
    );
    return res.status(201).json({ ok: true, user: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ ok: false, error: "An account with that email already exists." });
    }
    return next(error);
  }
}

/**
 * Deactivates/reactivates an account or resets its password.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function updateAdminUser(req, res, next) {
  const userId = req.validated.params.id;
  const { is_active: activeState, password } = req.validated.body;
  if (userId === req.user.id && activeState === false) {
    return res.status(409).json({ ok: false, error: "You cannot deactivate your own account." });
  }

  let client;
  let transactionOpen = false;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    transactionOpen = true;
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      ["odads-admin-user-mutations"]
    );
    const targetResult = await client.query(
      `SELECT id, role, is_active
       FROM admin_users
       WHERE id = $1
       FOR UPDATE`,
      [userId]
    );
    const target = targetResult.rows[0];
    if (!target) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      return res.status(404).json({ ok: false, error: "Admin user not found." });
    }

    if (target.role === "admin" && target.is_active && activeState === false) {
      const activeAdmins = await client.query(
        `SELECT COUNT(*)::int AS count
         FROM admin_users
         WHERE role = 'admin' AND is_active = TRUE`
      );
      if (activeAdmins.rows[0].count <= 1) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        return res.status(409).json({ ok: false, error: "At least one active admin must remain." });
      }
    }

    const passwordHash = password ? await bcrypt.hash(password, BCRYPT_COST) : null;
    const updated = await client.query(
      `UPDATE admin_users
       SET password_hash = COALESCE($2, password_hash),
           is_active = COALESCE($3, is_active)
       WHERE id = $1
       RETURNING id, email, name, role, is_active, created_at`,
      [userId, passwordHash, activeState ?? null]
    );
    await client.query("COMMIT");
    transactionOpen = false;
    return res.status(200).json({ ok: true, user: updated.rows[0] });
  } catch (error) {
    if (client && transactionOpen) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Admin user update rollback failed.", rollbackError.code || "UNKNOWN");
      }
    }
    return next(error);
  } finally {
    if (client) client.release();
  }
}

export async function sendTestAlert(req, res, next) {
  try {
    const channels = await notifyAdmin(
      "OD ADS test alert",
      `Test alert requested by admin ${req.user.id}.`,
      { email: true }
    );
    return res.status(200).json({ ok: true, channels });
  } catch (error) {
    return next(error);
  }
}
