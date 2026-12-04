import "dotenv/config";
import bcrypt from "bcrypt";
import { z } from "zod";
import { closeDatabase, query } from "../config/database.js";

const BCRYPT_COST = 12;

async function createAdmin() {
  try {
    const config = z.object({
      email: z.string().trim().email().max(150),
      password: z.string()
        .min(12)
        .max(72)
        .refine((password) => Buffer.byteLength(password, "utf8") <= 72)
    }).safeParse({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD
    });

    if (!config.success) {
      console.error("Admin setup failed. Set a valid ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters.");
      process.exitCode = 1;
      return;
    }

    const email = config.data.email.toLowerCase();
    const passwordHash = await bcrypt.hash(config.data.password, BCRYPT_COST);
    await query(
      `INSERT INTO admin_users (email, password_hash, name, role, is_active)
       VALUES ($1, $2, $3, 'admin', TRUE)
       ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           name = EXCLUDED.name,
           role = 'admin',
           is_active = TRUE`,
      [email, passwordHash, "OD ADS Admin"]
    );
    console.info("OD ADS admin account is ready.");
  } catch (error) {
    console.error("Admin setup failed.", error.code || "UNKNOWN");
    process.exitCode = 1;
  } finally {
    try {
      await closeDatabase();
    } catch (error) {
      console.error("PostgreSQL pool shutdown failed.", error.code || "UNKNOWN");
      process.exitCode = 1;
    }
  }
}

await createAdmin();
