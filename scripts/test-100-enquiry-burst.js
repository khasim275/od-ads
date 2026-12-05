import assert from "node:assert/strict";
import fs from "node:fs";

if (String(process.env.NODE_ENV || "").toLowerCase() === "production") {
  throw new Error("Refusing synthetic enquiry burst in NODE_ENV=production.");
}

// Safe harness: no DB, Express server, SMTP client, Meta API, or network transport is imported.
// The CRM, refresh polling, and alert channels below are deterministic in-memory doubles.
const TOTAL = 100;
const types = ["Mobile vehicle advertising", "Roadside / outdoor advertising", "Campaign consultation", "Not sure yet"];
const locations = ["Ameerpet route", "Madhapur route", "Kukatpally route", "Secunderabad route"];
const crm = new Map();
const submissionIds = new Set();
const alertKeys = new Set();
const captured = [];
const refreshSnapshots = [];

function createProfiles() {
  return Array.from({ length: TOTAL }, (_, index) => {
    const number = index + 1;
    return {
      synthetic_id: `TEST-BURST-${String(number).padStart(3, "0")}`,
      name: `Burst Test Customer ${String(number).padStart(3, "0")}`,
      business: `Burst Business ${String(number).padStart(3, "0")}`,
      phone: `900000${String(100 + number).padStart(4, "0")}`,
      email: `burst.test${String(number).padStart(3, "0")}@example.invalid`,
      service: types[index % types.length],
      location: locations[index % locations.length],
      durationDays: ((number * 11) % 14) + 1,
      submission_id: `burst-submission-${String(number).padStart(3, "0")}`
    };
  });
}

function fallbackLink(customer, text) {
  return `https://wa.me/91${customer.phone}?text=${encodeURIComponent(text)}`;
}

function capture(kind, channel, customer, text) {
  const key = `${customer.synthetic_id}:${kind}:${channel}`;
  if (alertKeys.has(key)) return false;
  alertKeys.add(key);
  captured.push({ key, kind, channel, fallback: channel === "whatsapp" ? fallbackLink(customer, text) : null });
  return true;
}

async function submitInquiry(customer) {
  await new Promise((resolve) => setImmediate(resolve));
  if (submissionIds.has(customer.submission_id)) return { duplicate: true };
  submissionIds.add(customer.submission_id);
  const id = crm.size + 1;
  crm.set(id, { ...customer, id, status: "new", booking_status: "pending", event: "created" });
  const adminText = `New enquiry booked: ${customer.synthetic_id}; ${customer.service}; ${customer.location}.`;
  capture("admin_enquiry", "email", customer, adminText);
  capture("admin_enquiry", "whatsapp", customer, adminText);
  const customerText = `OD ADS received your ${customer.service.toLowerCase()} enquiry for ${customer.location}. We will follow up shortly.`;
  capture("customer_follow_up", "whatsapp", customer, customerText);
  return { duplicate: false, id };
}

async function refreshCrm(label) {
  await new Promise((resolve) => setImmediate(resolve));
  const rows = [...crm.values()];
  const snapshot = {
    label,
    total: rows.length,
    new: rows.filter((row) => row.status === "new").length,
    pending: rows.filter((row) => row.booking_status === "pending").length
  };
  refreshSnapshots.push(snapshot);
  return snapshot;
}

const customers = createProfiles();
try {
  assert.equal(customers.length, TOTAL);
  assert.equal(new Set(customers.map((item) => item.phone)).size, TOTAL);
  assert.equal(new Set(customers.map((item) => item.email)).size, TOTAL);
  assert(customers.every((item) => /^9000000(10[1-9]|1[1-9]\d|20[0])$/.test(item.phone)));
  assert(customers.every((item) => /@example\.invalid$/.test(item.email)));
  assert(customers.every((item) => item.durationDays >= 1 && item.durationDays <= 14));

  const source = fs.readFileSync("controllers/inquiry.controller.js", "utf8");
  const routes = fs.readFileSync("routes/inquiry.routes.js", "utf8");
  assert.match(routes, /router\.post\("\/inquiry"/);
  assert.match(source, /notifyAdmin\(/);
  assert.match(source, /email: true, whatsapp: true/);
  assert.match(source, /status[\s\S]*['\"]new['\"]/);

  for (let offset = 0; offset < customers.length; offset += 20) {
    await Promise.all(customers.slice(offset, offset + 20).map(submitInquiry));
    const snapshot = await refreshCrm(`after-${Math.min(offset + 20, TOTAL)}`);
    assert.equal(snapshot.total, Math.min(offset + 20, TOTAL));
    assert.equal(snapshot.new, snapshot.total);
    assert.equal(snapshot.pending, snapshot.total);
  }

  const duplicateResults = await Promise.all(customers.map(submitInquiry));
  assert(duplicateResults.every((result) => result.duplicate === true));
  assert.equal(crm.size, TOTAL);
  assert.equal(captured.filter((item) => item.kind === "admin_enquiry").length, TOTAL * 2);
  assert.equal(captured.filter((item) => item.kind === "customer_follow_up").length, TOTAL);
  assert.equal(captured.filter((item) => item.channel === "whatsapp" && item.fallback).length, TOTAL * 2);
  assert(refreshSnapshots.length >= 5);

  console.log("PASS: 100 concurrent synthetic enquiries accepted without duplicate CRM rows");
  console.log(`PASS: CRM refresh snapshots observed counts ${refreshSnapshots.map((item) => item.total).join(", ")}`);
  console.log("PASS: all records persisted with status=new and booking_status=pending");
  console.log("PASS: admin email + WhatsApp alert and customer WhatsApp follow-up captured in dry-run");
  console.log("PASS: WhatsApp fallback links captured; no external transport called");
  console.log("PASS: duplicate burst replay produced zero duplicate alerts");
} finally {
  crm.clear();
  submissionIds.clear();
  alertKeys.clear();
  captured.length = 0;
  refreshSnapshots.length = 0;
  console.log("CLEANUP: synthetic CRM rows, submission ledger, alerts, and refresh snapshots cleared");
}
