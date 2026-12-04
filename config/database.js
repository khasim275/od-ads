import pg from "pg";

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required before connecting to PostgreSQL.");
}

const maxConnections = Number.parseInt(process.env.PG_POOL_MAX || "10", 10);
if (!Number.isInteger(maxConnections) || maxConnections < 1 || maxConnections > 50) {
  throw new Error("PG_POOL_MAX must be an integer between 1 and 50.");
}

export const pool = new Pool({
  connectionString,
  max: maxConnections,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: process.env.DATABASE_SSL === "1" ? { rejectUnauthorized: true } : undefined
});

pool.on("error", (error) => {
  console.error("Unexpected error from an idle PostgreSQL client:", error.message);
});

export function query(text, values) {
  return pool.query(text, values);
}

export async function checkDatabaseConnection() {
  await pool.query("SELECT 1");
}

export function closeDatabase() {
  return pool.end();
}
