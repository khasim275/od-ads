import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../config/database.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schemaPath = path.join(projectRoot, "database", "schema.sql");
const migrationsDirectory = path.join(projectRoot, "database", "migrations");

async function migrate() {
  const client = await pool.connect();
  try {
    const schema = await fs.readFile(schemaPath, "utf8");
    await client.query("BEGIN");
    await client.query(schema);
    await client.query("COMMIT");
    const migrationFiles = (await fs.readdir(migrationsDirectory).catch(() => []))
      .filter((file) => /^\d+_(?!.*\.down\.sql$).*\.sql$/.test(file))
      .sort();
    for (const migrationFile of migrationFiles) {
      const migration = await fs.readFile(path.join(migrationsDirectory, migrationFile), "utf8");
      await client.query(migration);
      console.info(`Applied ${migrationFile}.`);
    }
    console.info("PostgreSQL schema migration completed.");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("PostgreSQL schema migration failed:", error.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch(async (error) => {
  console.error("Unable to run PostgreSQL migration:", error.message);
  process.exitCode = 1;
  await pool.end();
});
