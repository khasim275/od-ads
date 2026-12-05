import "dotenv/config";
import { closeDatabase } from "../config/database.js";
import { releaseExpiredHolds } from "../services/holdRelease.js";
import { runCampaignLifecycleSweep } from "../services/campaignScheduler.js";

const job = process.argv[2] || "campaign-lifecycle";
try { const result = job === "hold-release" ? await releaseExpiredHolds() : await runCampaignLifecycleSweep(); console.log(JSON.stringify(result)); } finally { await closeDatabase(); }
