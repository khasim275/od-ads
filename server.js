import "dotenv/config";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkDatabaseConnection, closeDatabase, query } from "./config/database.js";
import { requireAuth, requireRole } from "./middleware/auth.js";
import adminRoutes from "./routes/admin.routes.js";
import authRoutes from "./routes/auth.routes.js";
import googleAuthRoutes from "./routes/google-auth.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import calendarRoutes from "./routes/calendar.routes.js";
import inquiryRoutes from "./routes/inquiry.routes.js";
import publicRoutes from "./routes/public.routes.js";
import { adminQuoteRoutes, publicQuoteAliasRoutes, publicQuoteRoutes } from "./routes/quote.routes.js";
import { lastBackup } from "./services/backup.js";
import { getSchedulerStatus, startCampaignScheduler, stopCampaignScheduler } from "./services/campaignScheduler.js";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const adminDirectory = path.join(projectRoot, "admin");
const isProduction = process.env.NODE_ENV === "production";

function configureTrustProxy(app) {
  const value = (process.env.TRUST_PROXY || "0").trim();
  if (value === "0" || value.toLowerCase() === "false") {
    app.set("trust proxy", false);
    return;
  }
  if (/^\d+$/.test(value)) {
    app.set("trust proxy", Number(value));
    return;
  }
  const proxies = value.split(",").map((proxy) => proxy.trim()).filter(Boolean);
  if (proxies.length === 0) {
    throw new Error("TRUST_PROXY must be 0, a hop count, or a list of trusted proxies.");
  }
  app.set("trust proxy", proxies);
}

function requestLogger(req, res, next) {
  const startedAt = process.hrtime.bigint();
  const requestPath = /^\/(q|p|calendar)\//.test(req.path) ? "/[redacted]" : req.path;
  res.on("finish", () => {
    const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    console.info(`${req.method} ${requestPath} ${res.statusCode} ${elapsedMs.toFixed(1)}ms`);
  });
  next();
}

function noStore(_req, res, next) {
  res.set("Cache-Control", "no-store");
  next();
}

function sendFile(filePath) {
  return (_req, res, next) => {
    const relativePath = path.relative(projectRoot, filePath);
    res.sendFile(relativePath, { root: projectRoot }, (error) => {
      if (error) next(error);
    });
  };
}

function sendAdminPage(filename) {
  return sendFile(path.join(adminDirectory, filename));
}

function requireJsonApiBody(req, res, next) {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
      !req.is(["application/json", "application/*+json"])) {
    return res.status(415).json({ ok: false, error: "API requests must use JSON." });
  }
  return next();
}

function notFound(req, res) {
  if (req.path === "/api" || req.path.startsWith("/api/")) {
    return res.status(404).json({ ok: false, error: "Not found." });
  }
  return res.status(404).type("text").send("Not found.");
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
    ? error.status
    : 500;
  const code = error.code || error.type || "UNKNOWN";
  console.error("Request failed.", { method: req.method, path: req.path, status, code });

  const message = status === 413
    ? "Request body is too large."
    : status < 500
      ? "Invalid request."
      : "The request could not be completed. Please try again.";
  if (req.path === "/api" || req.path.startsWith("/api/")) {
    return res.status(status).json({ ok: false, error: message });
  }
  return res.status(status).type("text").send(status === 404 ? "Not found." : "The request could not be completed.");
}

function createContentSecurityPolicy() {
  const directives = {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    connectSrc: ["'self'", "https://challenges.cloudflare.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
    formAction: ["'self'", "mailto:"],
    frameAncestors: ["'self'"],
    frameSrc: ["'self'", "https://www.google.com", "https://maps.google.com", "https://challenges.cloudflare.com"],
    imgSrc: ["'self'", "data:", "blob:"],
    mediaSrc: ["'self'", "blob:"],
    objectSrc: ["'none'"],
    scriptSrc: ["'self'", "https://cdn.jsdelivr.net", "https://challenges.cloudflare.com"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"]
  };
  if (isProduction) directives.upgradeInsecureRequests = [];
  return { directives };
}

/**
 * Creates the OD ADS web application with explicit public and authenticated routes.
 * @returns {import("express").Express}
 */
export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  configureTrustProxy(app);

  app.use(requestLogger);
  app.use(compression());
  app.use(cors({ origin: false }));
  app.use(helmet({
    contentSecurityPolicy: createContentSecurityPolicy(),
    crossOriginEmbedderPolicy: false
  }));
  app.use(cookieParser());
  app.use("/api/admin", noStore);
  app.use(express.json({
    limit: "100kb",
    type: ["application/json", "application/*+json"]
  }));
  app.use("/api", requireJsonApiBody);
  app.use("/api/admin", authRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/auth", googleAuthRoutes);
  app.use("/api/admin", adminQuoteRoutes);
  app.use("/api/admin", requireAuth);

  app.get("/api/admin/health", noStore, async (_req, res) => {
    try {
      const [databaseResult, scheduler, backup] = await Promise.all([
        query("SELECT 1"),
        getSchedulerStatus(),
        lastBackup()
      ]);
      return res.status(200).json({
        ok: true,
        uptimeSeconds: Math.round(process.uptime()),
        database: { ok: databaseResult.rowCount === 1 },
        scheduler,
        lastBackup: backup
      });
    } catch (error) {
      return res.status(503).json({ ok: false, error: error.code || "ADMIN_HEALTH_UNAVAILABLE" });
    }
  });

  app.use("/api", inquiryRoutes);
  app.use("/api", publicRoutes);
  app.use("/api", publicQuoteRoutes);
  app.use("/api/quote-public", publicQuoteAliasRoutes);
  app.use("/api/analytics", analyticsRoutes);
  app.use(calendarRoutes);

  app.get("/api/health", noStore, async (_req, res) => {
    const checkedAt = new Date().toISOString();
    let database = { ok: false };
    let scheduler = { ok: false, error: "Scheduler state unavailable." };
    let backup = null;
    try {
      await query("SELECT 1");
      database = { ok: true };
    } catch (error) {
      database = { ok: false, error: error.code || "DATABASE_UNAVAILABLE" };
    }
    try {
      scheduler = { ok: true, ...await getSchedulerStatus() };
      backup = await lastBackup();
    } catch (error) {
      scheduler = { ok: false, error: error.code || "SCHEDULER_UNAVAILABLE" };
    }
    const folders = {};
    for (const name of ["uploads", "backups"]) {
      const folder = path.join(projectRoot, name);
      try {
        const stat = await fs.statfs(folder);
        folders[name] = { availableBytes: stat.bavail * stat.bsize };
      } catch {
        folders[name] = { availableBytes: null };
      }
    }
    const ok = database.ok;
    return res.status(ok ? 200 : 503).json({
      ok,
      checkedAt,
      uptimeSeconds: Math.round(process.uptime()),
      database,
      scheduler,
      lastBackup: backup,
      disk: folders
    });
  });

  app.get("/", sendFile(path.join(projectRoot, "index.html")));
  app.get("/index.html", sendFile(path.join(projectRoot, "index.html")));
  app.get("/styles.css", sendFile(path.join(projectRoot, "styles.css")));
  app.get("/app.js", sendFile(path.join(projectRoot, "app.js")));
  app.use("/assets", express.static(path.join(projectRoot, "assets"), {
    dotfiles: "deny",
    index: false
  }));
  app.use("/public", express.static(path.join(projectRoot, "public"), {
    dotfiles: "deny",
    index: false
  }));
  app.get("/media/:file", noStore, (req, res, next) => {
    const requestedFile = String(req.params.file || "");
    const safeFile = path.basename(requestedFile);
    if (!safeFile || safeFile !== requestedFile) return res.status(404).type("text").send("Not found.");
    const mediaPath = path.join(projectRoot, "uploads", safeFile);
    res.sendFile(mediaPath, { dotfiles: "deny" }, (error) => {
      if (error) next(error);
    });
  });
  app.get("/q/:token", noStore, async (req, res, next) => {
    try {
      const result = await query("SELECT id FROM quotes WHERE public_token = $1 AND deleted_at IS NULL", [req.params.token]);
      if (!result.rowCount) return res.status(404).type("text").send("Not found.");
      return sendFile(path.join(projectRoot, "public", "quote.html"))(req, res, next);
    } catch (error) { return next(error); }
  });
  app.get("/p/:token", noStore, async (req, res, next) => {
    try {
      const result = await query("SELECT id FROM campaign_leads WHERE public_token = $1 AND deleted_at IS NULL", [req.params.token]);
      if (!result.rowCount) return res.status(404).type("text").send("Not found.");
      return sendFile(path.join(projectRoot, "public", "proof.html"))(req, res, next);
    } catch (error) { return next(error); }
  });

  app.get("/admin/login", noStore, sendAdminPage("login.html"));
  app.get("/admin/setup", noStore, async (req, res, next) => {
    try {
      const result = await query("SELECT COUNT(*)::int AS count FROM admin_users");
      if (result.rows[0].count > 0) return res.redirect("/admin/login");
      return sendAdminPage("setup.html")(req, res, next);
    } catch (error) { return next(error); }
  });
  app.get("/admin/signup", noStore, async (req, res, next) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    const tokenHash = createHash("sha256").update(token).digest("hex");
    try {
      const result = await query(
        "SELECT id FROM admin_invites WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()",
        [tokenHash]
      );
      if (!result.rows[0]) return res.redirect("/admin/login");
      return sendAdminPage("signup.html")(req, res, next);
    } catch (error) { return next(error); }
  });
  app.get("/admin/admin.css", noStore, sendAdminPage("admin.css"));
  app.get("/admin/admin.js", noStore, sendAdminPage("admin.js"));

  const adminPages = [
    ["/admin/dashboard", "dashboard.html", null],
    ["/admin/inquiries", "inquiries.html", null],
    ["/admin/campaigns", "campaigns.html", null],
    ["/admin/analytics", "analytics.html", null],
    ["/admin/settings", "settings.html", null],
    ["/admin/users", "users.html", requireRole("admin")]
  ];
  for (const [route, filename, roleGuard] of adminPages) {
    const handlers = [requireAuth];
    if (roleGuard) handlers.push(roleGuard);
    handlers.push(noStore, sendAdminPage(filename));
    app.get(route, ...handlers);
  }
  app.get("/admin/inquiries/:id", requireAuth, noStore, sendAdminPage("inquiry-detail.html"));
  app.get("/admin/campaigns/:id", requireAuth, noStore, sendAdminPage("campaign-detail.html"));
  app.get("/admin", requireAuth, noStore, (_req, res) => res.redirect("/admin/dashboard"));
  app.use("/admin", requireAuth, (_req, res) => res.status(404).type("text").send("Not found."));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

function validateStartupConfiguration() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is required.");
  if (isProduction && (
    secret === "change_this_to_a_long_random_secret" ||
    secret.length < 32
  )) {
    throw new Error("Production requires a non-default JWT_SECRET of at least 32 characters.");
  }

  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  return port;
}

function startupFailureCode(error) {
  if (error.code === "ECONNREFUSED") return "DATABASE_UNREACHABLE";
  if (error.code === "28P01") return "DATABASE_AUTH_FAILED";
  if (error.code === "3D000") return "DATABASE_NOT_FOUND";
  if (error.code === "EADDRINUSE") return "PORT_IN_USE";
  if (error.message?.includes("JWT_SECRET")) return "JWT_SECRET_INVALID";
  if (error.message?.includes("PORT")) return "PORT_INVALID";
  if (error.message?.includes("TRUST_PROXY")) return "TRUST_PROXY_INVALID";
  return error.code || "UNKNOWN";
}

/**
 * Checks required configuration and PostgreSQL before listening for requests.
 * @returns {Promise<import("node:http").Server>}
 */
export async function startServer() {
  const port = validateStartupConfiguration();
  await checkDatabaseConnection();
  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      console.info(`OD ADS server listening on port ${port}.`);
      startCampaignScheduler();
      resolve(server);
    });
    server.once("error", reject);
  });
}

function registerShutdownHandlers(server) {
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
      stopCampaignScheduler();
    console.info(`Received ${signal}; shutting down OD ADS.`);

    const timeout = setTimeout(() => {
      console.error("Graceful shutdown timed out.");
      if (typeof server.closeAllConnections === "function") server.closeAllConnections();
    }, 10_000);
    timeout.unref();

    server.close(async (error) => {
      clearTimeout(timeout);
      if (error) {
        console.error("HTTP server shutdown failed.", error.code || "UNKNOWN");
        process.exitCode = 1;
      }
      try {
        await closeDatabase();
      } catch (closeError) {
        console.error("PostgreSQL pool shutdown failed.", closeError.code || "UNKNOWN");
        process.exitCode = 1;
      }
    });
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

export const app = createApp();

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === invokedFile) {
  startServer()
    .then(registerShutdownHandlers)
    .catch(async (error) => {
      console.error("OD ADS server startup failed.", startupFailureCode(error));
      try {
        await closeDatabase();
      } catch (closeError) {
        console.error("PostgreSQL pool shutdown failed.", closeError.code || "UNKNOWN");
      }
      process.exitCode = 1;
    });
}
