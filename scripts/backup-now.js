import "dotenv/config";
import { closeDatabase } from "../config/database.js";
import { runBackup } from "../services/backup.js";

try {
  const result = await runBackup();
  console.info(`Backup completed: ${result.filePath} (${result.sizeBytes} bytes).`);
} catch (error) {
  console.error("Backup failed:", error.message);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
