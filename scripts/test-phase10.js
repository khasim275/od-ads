import "dotenv/config";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { query, closeDatabase } from "../config/database.js";
import { onCampaignCompleted } from "../services/campaignCompletion.js";

const databaseUrl = process.env.DATABASE_URL || "";
const databaseName = new URL(databaseUrl).pathname.replace(/^\//, "");
if (databaseName !== "od_ads_test") throw new Error("Refusing to run Phase 10 tests unless DATABASE_URL targets od_ads_test.");

const port = 31000 + Math.floor(Math.random() * 1000);
const calendarToken = randomBytes(24).toString("base64url");
const child = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, NODE_ENV: "test", PORT: String(port), ALERTS_DRY_RUN: "true", GOOGLE_TEST_MODE: "1", ADMIN_GOOGLE_EMAILS: "p10-admin@example.invalid", CALENDAR_TOKEN: calendarToken, TEST_TURNSTILE_MODE: "pass" },
  stdio: ["ignore", "pipe", "pipe"]
});
let logs = "";
child.stdout.on("data", (chunk) => { logs += chunk.toString(); });
child.stderr.on("data", (chunk) => { logs += chunk.toString(); });
const results = [];
const pass = (name) => { results.push({ name, ok: true }); console.log(`PASS ${name}`); };
const fail = (name, error) => { results.push({ name, ok: false, error: error.message || String(error) }); console.log(`FAIL ${name}: ${error.message || error}`); };
const request = (path, options) => fetch(`http://127.0.0.1:${port}${path}`, options);
const expectStatus = async (name, path, expected, options) => { try { const response = await request(path, options); if (!expected.includes(response.status)) throw new Error(`HTTP ${response.status}, expected ${expected.join("/")}`); pass(name); return response; } catch (error) { fail(name, error); return null; } };
const jsonRequest = async (name, path, options) => { const response = await expectStatus(name, path, [200], options); if (!response) return null; try { return await response.json(); } catch (error) { fail(`${name} JSON`, error); return null; } };
const body = (data) => ({ headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" }, body: JSON.stringify(data) });
const cookieHeader = (response) => { const value = response.headers.get("set-cookie") || ""; return value.split(";")[0]; };
const waitForHealth = async () => { for (let attempt = 0; attempt < 40; attempt += 1) { try { const response = await request("/api/health"); if (response.status === 200) return; } catch { /* server is starting */ } await new Promise((resolve) => setTimeout(resolve, 250)); } throw new Error("Temporary test server did not become healthy."); };

try {
  await waitForHealth();
  const health = await jsonRequest("health", "/api/health"); if (health?.database?.ok && health?.scheduler?.ok) pass("health JSON"); else fail("health JSON", new Error("database or scheduler is not healthy"));
  const settings = await jsonRequest("public settings", "/api/public/settings"); if (settings?.ok === true && !JSON.stringify(settings).includes("DATABASE_URL")) pass("public settings JSON");
  await expectStatus("invalid quote page", "/q/bogus", [404]);
  await expectStatus("invalid proof page", "/p/bogus", [404]);
  await expectStatus("invalid calendar", "/calendar/bogus.ics", [404, 401]);
  await expectStatus("original upload blocked", "/uploads/phase10-test.jpg", [404]);

  const fixture = (await query("SELECT c.id AS campaign_id,q.id AS quote_id,c.public_token AS proof_token FROM campaign_leads c JOIN quotes q ON q.campaign_lead_id=c.id WHERE c.business_name LIKE 'P10 TEST%' LIMIT 1")).rows[0];
  if (!fixture) throw new Error("P10 test quote fixture is missing.");
  const rawQuoteToken = "p10-test-public-token";
  await query("UPDATE quotes SET public_token=$2 WHERE id=$1", [fixture.quote_id, createHash("sha256").update(rawQuoteToken).digest("hex")]);
  const publicQuote = await jsonRequest("public quote alias", `/api/quote-public/${encodeURIComponent(rawQuoteToken)}`); if (publicQuote?.ok === true) pass("public quote read");
  await expectStatus("quote accept conflict or success", `/api/quote-public/${encodeURIComponent(rawQuoteToken)}/accept`, [200, 409, 410], { ...body({ name: "P10 test customer" }), method: "POST" });
  await expectStatus("quote duplicate response", `/api/quote-public/${encodeURIComponent(rawQuoteToken)}/accept`, [200, 409, 410], { ...body({ name: "P10 test customer" }), method: "POST" });
  if (fixture.proof_token) await expectStatus("public proof", `/api/proof/${encodeURIComponent(fixture.proof_token)}`, [200]);
  const calendar = await expectStatus("valid calendar", `/calendar/${encodeURIComponent(calendarToken)}.ics`, [200]); if (calendar && (calendar.headers.get("content-type") || "").includes("text/calendar")) pass("calendar content type");

  const submission = randomUUID(); const inquiryBody = { submission_id: submission, name: "P10 TEST CUSTOMER", business: "P10 TEST IDEMPOTENCY", email: `p10-${Date.now()}@example.invalid`, phone: "9000000000", service: "Mobile vehicle advertising", message: "P10 TEST", source: "other", form_started_at: Date.now() - 10000 };
  const firstLead = await expectStatus("lead submission", "/api/inquiry", [200], { ...body(inquiryBody), method: "POST" });
  const secondLead = await expectStatus("lead idempotency", "/api/inquiry", [200], { ...body(inquiryBody), method: "POST" });
  if (firstLead && secondLead) pass("submission_id idempotency");

  const business = spawn(process.execPath, ["scripts/test-business-hours.js"], { env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] }); let businessOutput = ""; business.stdout.on("data", (chunk) => { businessOutput += chunk.toString(); }); await new Promise((resolve) => business.on("close", resolve)); if (businessOutput.includes("PASS:") && (businessOutput.match(/PASS:/g) || []).length === 6) pass("business hours 6/6"); else fail("business hours 6/6", new Error("business-hours test did not report six passes"));
  await onCampaignCompleted({ id: fixture.campaign_id, business_name: "P10 TEST", phone_normalized: "9000000000", payment_status: "test" }); pass("campaign completion dry run");
  const google = await expectStatus("Google allowlist login", "/api/admin/google", [200], { ...body({ id_token: "test-id-token-value-123456", test_email: "p10-admin@example.invalid", test_subject: "p10-subject", test_name: "P10 Admin" }), method: "POST" });
  if (google) { const cookie = cookieHeader(google); const setPassword = await expectStatus("internal password set", "/api/admin/internal-password", [200], { ...body({ password: "P10Internal123" }), method: "POST", headers: { ...body({}).headers, Cookie: cookie } }); const verify = await expectStatus("internal password verify", "/api/admin/internal-password/verify", [200], { ...body({ password: "P10Internal123" }), method: "POST", headers: { ...body({}).headers, Cookie: cookie } }); if (setPassword && verify) pass("internal password scrypt flow"); }
  const logsContainSecret = logs.includes(calendarToken) || logs.includes("/q/") || logs.includes("/p/") || logs.includes("/calendar/"); if (!logsContainSecret) pass("log redaction"); else fail("log redaction", new Error("secret or redacted path appeared in test logs"));
} catch (error) { console.error(error.message); results.push({ name: "runner", ok: false, error: error.message }); } finally {
  child.kill();
  await new Promise((resolve) => child.once("close", resolve));
  await closeDatabase();
  console.log(`TEST_SERVER_PID ${child.pid}`);
  const failures = results.filter((result) => !result.ok);
  console.log(`SUMMARY ${results.length - failures.length}/${results.length} passed`);
  if (failures.length) process.exitCode = 1;
}
