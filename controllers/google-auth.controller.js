import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import { pool, query } from "../config/database.js";
import { issueAdminSession } from "./admin.controller.js";
import { hashPassword } from "../utils/password.js";

const STATE_COOKIE = "odads_google_state";
const ROLE_COOKIE = "odads_google_role";
const CUSTOMER_COOKIE = "odads_customer_token";

function configured() {
  return Boolean(String(process.env.GOOGLE_CLIENT_ID || "").trim() && String(process.env.GOOGLE_CLIENT_SECRET || "").trim());
}

function allowlistedAdmin(email) {
  return String(process.env.ADMIN_GOOGLE_EMAILS || "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean).includes(email);
}

function cookieOptions(maxAge) {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/auth", maxAge };
}

function clearOAuthCookies(res) {
  res.clearCookie(STATE_COOKIE, cookieOptions(0));
  res.clearCookie(ROLE_COOKIE, cookieOptions(0));
}

function redirectForRole(role, error = "") {
  const target = role === "admin" ? "/admin/login" : "/";
  return error ? `${target}?google=${encodeURIComponent(error)}` : target;
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

function customerCookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 8 * 60 * 60 * 1000 };
}

function issueCustomerSession(res, customer) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured.");
  const token = jwt.sign({}, secret, { algorithm: "HS256", subject: String(customer.id), expiresIn: "8h" });
  res.cookie(CUSTOMER_COOKIE, token, customerCookieOptions());
}

function callbackUrl() {
  return process.env.GOOGLE_CALLBACK_URL || `${String(process.env.PUBLIC_BASE_URL || process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "")}/auth/google/callback`;
}

export function googleOAuthStatus(_req, res) {
  res.set("Cache-Control", "no-store");
  return res.json({ ok: true, google_oauth_enabled: configured() });
}

export function startGoogleOAuth(req, res) {
  const role = req.query.role === "customer" ? "customer" : "admin";
  if (!configured()) return res.redirect(redirectForRole(role, "unconfigured"));
  const state = randomBytes(32).toString("base64url");
  res.cookie(STATE_COOKIE, state, cookieOptions(10 * 60 * 1000));
  res.cookie(ROLE_COOKIE, role, cookieOptions(10 * 60 * 1000));
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: callbackUrl(),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account"
  });
  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
}

async function fetchGoogleProfile(code) {
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: callbackUrl(),
      grant_type: "authorization_code"
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!tokenResponse.ok) throw new Error("GOOGLE_TOKEN_EXCHANGE_FAILED");
  const tokens = await tokenResponse.json();
  if (!tokens.access_token) throw new Error("GOOGLE_ACCESS_TOKEN_MISSING");
  const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { authorization: `Bearer ${tokens.access_token}` },
    signal: AbortSignal.timeout(10_000)
  });
  if (!profileResponse.ok) throw new Error("GOOGLE_PROFILE_FAILED");
  const profile = await profileResponse.json();
  const email = String(profile.email || "").trim().toLowerCase();
  if (!email || !profile.sub || profile.email_verified !== true) throw new Error("GOOGLE_EMAIL_NOT_VERIFIED");
  return { email, sub: String(profile.sub), name: String(profile.name || email).slice(0, 100), avatarUrl: String(profile.picture || "").slice(0, 1000) || null };
}

async function adminCallback(client, profile, req, res) {
  if (!allowlistedAdmin(profile.email)) return { error: "not_allowed" };
  let result = await client.query("SELECT id,email,name,role,is_active,created_at FROM admin_users WHERE email=$1 FOR UPDATE", [profile.email]);
  let user = result.rows[0];
  if (user && !user.is_active) return { error: "inactive" };
  if (!user) {
    const placeholder = await hashPassword(randomBytes(32).toString("hex"));
    result = await client.query(
      "INSERT INTO admin_users (email,password_hash,name,role,google_subject) VALUES ($1,$2,$3,'admin',$4) RETURNING id,email,name,role,is_active,created_at",
      [profile.email, placeholder, profile.name, profile.sub]
    );
    user = result.rows[0];
  } else {
    await client.query("UPDATE admin_users SET google_subject=$2 WHERE id=$1", [user.id, profile.sub]);
  }
  await client.query("INSERT INTO audit_log (entity,entity_id,action,actor,after_json) VALUES ('admin_user',$1,'google_oauth_login',$2,$3)", [String(user.id), String(user.id), JSON.stringify({ provider: "google" })]);
  issueAdminSession(res, user);
  return { user };
}

async function customerCallback(client, profile, req, res) {
  let result = await client.query("SELECT id,email,name,google_subject,auth_provider,is_active FROM customer_users WHERE google_subject=$1 OR email=$2 FOR UPDATE", [profile.sub, profile.email]);
  let customer = result.rows[0];
  if (customer && !customer.is_active) return { error: "inactive" };
  if (!customer) {
    result = await client.query(
      "INSERT INTO customer_users (email,name,google_subject,avatar_url,auth_provider) VALUES ($1,$2,$3,$4,'google') RETURNING id,email,name,google_subject,auth_provider,is_active",
      [profile.email, profile.name, profile.sub, profile.avatarUrl]
    );
    customer = result.rows[0];
  } else {
    const provider = customer.auth_provider === "password" ? "password_google" : customer.auth_provider;
    await client.query("UPDATE customer_users SET name=$2,google_subject=$3,avatar_url=$4,auth_provider=$5,updated_at=NOW() WHERE id=$1", [customer.id, profile.name, profile.sub, profile.avatarUrl, provider]);
    customer.auth_provider = provider;
  }
  await client.query("UPDATE inquiries SET customer_user_id=$1 WHERE customer_user_id IS NULL AND LOWER(email)=LOWER($2)", [customer.id, profile.email]);
  await client.query("INSERT INTO audit_log (entity,entity_id,action,actor,after_json) VALUES ('customer_user',$1,'google_oauth_login',$2,$3)", [String(customer.id), `customer:${customer.id}`, JSON.stringify({ provider: "google" })]);
  issueCustomerSession(res, customer);
  return { customer };
}

export async function googleOAuthCallback(req, res) {
  const role = req.cookies[ROLE_COOKIE] === "customer" ? "customer" : "admin";
  const state = req.cookies[STATE_COOKIE];
  clearOAuthCookies(res);
  if (!configured() || !safeEqual(state, req.query.state) || typeof req.query.code !== "string") return res.redirect(redirectForRole(role, "invalid"));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const profile = await fetchGoogleProfile(req.query.code);
    const result = role === "admin" ? await adminCallback(client, profile, req, res) : await customerCallback(client, profile, req, res);
    if (result.error) { await client.query("ROLLBACK"); return res.redirect(redirectForRole(role, result.error)); }
    await client.query("COMMIT");
    return res.redirect(redirectForRole(role));
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Google OAuth callback failed.", error.code || "GOOGLE_OAUTH_FAILED");
    return res.redirect(redirectForRole(role, "failed"));
  } finally { client.release(); }
}
