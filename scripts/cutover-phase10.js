import "dotenv/config";
import { query, closeDatabase } from "../config/database.js";

if (process.env.CUTOVER_CONFIRM !== "yes-live") throw new Error("CUTOVER_CONFIRM must be yes-live.");
try { await query("SELECT 1"); console.log("Phase 10 cutover prerequisite verified."); } finally { await closeDatabase(); }
