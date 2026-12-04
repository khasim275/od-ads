import jwt from "jsonwebtoken";
import { query } from "../config/database.js";

export const ADMIN_TOKEN_COOKIE = "odads_admin_token";

function unauthorized(req, res) {
  res.set("Cache-Control", "no-store");
  if (req.originalUrl.startsWith("/api/")) {
    return res.status(401).json({ ok: false, error: "Authentication required." });
  }
  return res.redirect("/admin/login");
}

function getToken(req) {
  const authorization = req.get("authorization");
  if (authorization) {
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() : "";
  }
  return req.cookies?.[ADMIN_TOKEN_COOKIE] || "";
}

/**
 * Verifies an admin JWT, reloads the account, and rejects inactive users.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export async function requireAuth(req, res, next) {
  res.set("Cache-Control", "no-store");
  const token = getToken(req);
  if (!token) return unauthorized(req, res);

  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured.");

  let claims;
  try {
    claims = jwt.verify(token, secret, { algorithms: ["HS256"] });
  } catch {
    return unauthorized(req, res);
  }

  if (!claims || typeof claims !== "object") return unauthorized(req, res);
  const userId = Number(claims.sub);
  if (!Number.isSafeInteger(userId) || userId < 1) return unauthorized(req, res);

  const result = await query(
    `SELECT id, email, name, role, is_active
     FROM admin_users
     WHERE id = $1`,
    [userId]
  );
  const user = result.rows[0];
  if (!user || !user.is_active) return unauthorized(req, res);

  req.user = user;
  return next();
}

/**
 * Restricts a route to one or more admin roles.
 * @param {...("admin"|"staff")} roles
 * @returns {import("express").RequestHandler}
 */
export function requireRole(...roles) {
  return (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ ok: false, error: "You do not have permission to do that." });
    }
    return next();
  };
}

/**
 * Requires the custom request header used by state-changing admin API calls.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export function requireAdminMutationHeader(req, res, next) {
  res.set("Cache-Control", "no-store");
  if (req.get("X-Requested-With") !== "XMLHttpRequest") {
    return res.status(403).json({ ok: false, error: "Request verification failed." });
  }
  return next();
}
