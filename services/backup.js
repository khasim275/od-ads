import "dotenv/config";
import { createGzip } from "node:zlib";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { pool, query } from "../config/database.js";
import { notifyAdmin } from "./alerts.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backupDirectory = path.resolve(process.env.BACKUP_DIR || path.join(projectRoot, "backups"));

function connectionParts() {
  const url = new URL(process.env.DATABASE_URL);
  return {
    host: url.hostname,
    port: url.port || "5432",
    username: decodeURIComponent(url.username),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
    password: decodeURIComponent(url.password)
  };
}

function runPgDump(outputPath) {
  const db = connectionParts();
  const args = ["--format=plain", "--clean", "--if-exists", "--no-owner", "--no-acl", "--host", db.host, "--port", db.port, "--username", db.username, "--dbname", db.database];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PG_DUMP_PATH || "pg_dump", args, {
      env: { ...process.env, PGPASSWORD: db.password },
      stdio: ["ignore", "pipe", "pipe"]
    });
    const chunks = [];
    child.stderr.on("data", (chunk) => chunks.push(chunk));
    const file = createWriteStream(outputPath);
    pipeline(child.stdout, createGzip(), file)
      .catch((error) => child.kill() || reject(error));
    child.on("error", (error) => reject(error));
    child.on("close", (code) => {
      if (code === 0) return resolve();
      reject(new Error(Buffer.concat(chunks).toString("utf8").trim() || `pg_dump exited with code ${code}`));
    });
  });
}

async function pruneBackups() {
  const entries = (await fs.readdir(backupDirectory)).filter((name) => /^od_ads_\d{8}_\d{4}\.sql\.gz$/.test(name)).sort().reverse();
  for (const name of entries.slice(14)) await fs.rm(path.join(backupDirectory, name), { force: true });
}

export async function runBackup() {
  await fs.mkdir(backupDirectory, { recursive: true });
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()).replace(/[^0-9]/g, "");
  const filePath = path.join(backupDirectory, `od_ads_${stamp}.sql.gz`);
  let logId;
  try {
    const started = await query("INSERT INTO backup_log (file_path, status) VALUES ($1, 'started') RETURNING id", [filePath]);
    logId = started.rows[0].id;
    await runPgDump(filePath);
    const stat = await fs.stat(filePath);
    await query("UPDATE backup_log SET status = 'ok', size_bytes = $2, completed_at = NOW() WHERE id = $1", [logId, stat.size]);
    if (process.env.BACKUP_SYNC_DIR) {
      await fs.mkdir(process.env.BACKUP_SYNC_DIR, { recursive: true });
      await fs.copyFile(filePath, path.join(process.env.BACKUP_SYNC_DIR, path.basename(filePath)));
    } else console.warn("BACKUP_SYNC_DIR is not configured; backup is stored locally only.");
    await pruneBackups();
    return { filePath, sizeBytes: stat.size };
  } catch (error) {
    if (logId) await query("UPDATE backup_log SET status = 'failed', error = $2, completed_at = NOW() WHERE id = $1", [logId, error.message]);
    await notifyAdmin("Database backup failed", error.message, { email: true });
    throw error;
  }
}

export async function lastBackup() {
  const result = await query("SELECT completed_at, status, file_path, size_bytes FROM backup_log ORDER BY created_at DESC LIMIT 1");
  return result.rows[0] || null;
}

export { backupDirectory };
