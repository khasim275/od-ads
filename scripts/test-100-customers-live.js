import assert from "node:assert/strict";

if (String(process.env.NODE_ENV || "").toLowerCase() === "production") {
  throw new Error("Refusing synthetic test in NODE_ENV=production.");
}

// This harness is intentionally self-contained: it never imports the live DB, SMTP,
// WhatsApp, or scheduler modules and never makes network requests.
const TOTAL = 100;
const ADMIN_PHONE = "917671856215";
const adTypes = [
  "Auto-Rickshaw Full Back Panel",
  "Share Auto Side Branding",
  "Cargo Bike Street Promo",
  "Local Market Route Pack"
];
const locations = ["Ameerpet route", "Madhapur route", "Kukatpally route", "Secunderabad route"];
const sentKeys = new Set();
const captured = [];

function customerType(campaignType) {
  const type = campaignType.toLowerCase();
  if (type.includes("auto") || type.includes("bike")) return "mobile vehicle advertising campaign";
  return "roadside/outdoor advertising campaign";
}

function waFallback(phone, text) {
  return `https://wa.me/91${phone}?text=${encodeURIComponent(text)}`;
}

function fakeProfiles() {
  return Array.from({ length: TOTAL }, (_, index) => {
    const number = index + 1;
    const durationDays = number % 5 === 0 ? 3 : ((number * 7) % 14) + 1;
    const state = number <= 40 ? "active" : number <= 60 ? "expiring_today" : number <= 80 ? "expired_3d" : "expired_7d";
    return {
      synthetic_id: `TEST-100-${String(number).padStart(3, "0")}`,
      name: `OD ADS Test Customer ${String(number).padStart(3, "0")}`,
      phone: `9000000${String(number).padStart(3, "0")}`,
      email: `odads.test${String(number).padStart(3, "0")}@example.invalid`,
      campaign_type: adTypes[(number - 1) % adTypes.length],
      location: locations[(number - 1) % locations.length],
      durationDays,
      state,
      crm_status: "new",
      booking_status: "pending"
    };
  });
}

function dispatch(kind, customer, channel, body) {
  const key = `${customer.synthetic_id}:${kind}:${channel}`;
  if (sentKeys.has(key)) return false;
  sentKeys.add(key);
  captured.push({ key, channel, kind, fallback: channel === "whatsapp" ? waFallback(customer.phone, body) : null });
  return true;
}

function runPass(customers) {
  const before = captured.length;
  for (const customer of customers) {
    customer.crm_status = customer.state === "active" ? "active" : "completed";
    customer.booking_status = customer.state === "active" ? "confirmed" : "cancelled";
    const type = customerType(customer.campaign_type);
    if (customer.state === "active") {
      const offer = `OD ADS ${type} offer for ${customer.location}. Reply to plan your next campaign.`;
      dispatch("active_offer", customer, "whatsapp", offer);
      dispatch("active_offer", customer, "email", offer);
    } else {
      const renewal = `OD ADS ${type} validity has expired. Please renew to continue; otherwise service/display will stop. Campaign ${customer.synthetic_id}.`;
      dispatch("customer_renewal", customer, "whatsapp", renewal);
      dispatch("customer_renewal", customer, "email", renewal);
      if (customer.state === "expired_3d" || customer.state === "expired_7d") {
        const admin = `Stop service for expired campaign ${customer.synthetic_id}; review customer renewal before restarting display.`;
        dispatch("admin_stop_service", customer, "whatsapp", admin);
        dispatch("admin_stop_service", customer, "email", admin);
      }
    }
  }
  return captured.length - before;
}

const customers = fakeProfiles();
try {
  assert.equal(customers.length, TOTAL);
  assert.equal(new Set(customers.map((item) => item.phone)).size, TOTAL);
  assert.equal(new Set(customers.map((item) => item.email)).size, TOTAL);
  assert(customers.every((item) => /^9000000\d{3}$/.test(item.phone)));
  assert(customers.every((item) => /@example\.invalid$/.test(item.email)));
  assert(customers.every((item) => item.durationDays >= 1 && item.durationDays <= 14));
  assert.equal(customers.filter((item) => item.durationDays === 3).length, 20);

  const firstCount = runPass(customers);
  const secondCount = runPass(customers);
  assert(firstCount > 0);
  assert.equal(secondCount, 0);
  assert.equal(captured.filter((item) => item.kind === "admin_stop_service").length, 80);
  assert.equal(captured.filter((item) => item.kind === "customer_renewal").length, 120);
  assert.equal(captured.filter((item) => item.channel === "whatsapp" && item.fallback).length, 140);
  assert(customers.every((item) => item.crm_status === "active" || item.crm_status === "completed"));
  assert(customers.every((item) => item.booking_status === "confirmed" || item.booking_status === "cancelled"));
  assert.equal(ADMIN_PHONE.length, 12);

  console.log("PASS: 100 synthetic customers generated with unique safe phones/emails");
  console.log("PASS: campaign types, locations, 1-14 day durations, 3-day, +3d, and +7d states represented");
  console.log("PASS: CRM and booking state updates verified for all 100 records");
  console.log(`PASS: Run #1 captured ${captured.length} dry-run alert events with WhatsApp fallbacks`);
  console.log("PASS: Run #2 captured 0 duplicate alerts");
  console.log("PASS: no external email/WhatsApp transport was called");
} finally {
  customers.length = 0;
  sentKeys.clear();
  captured.length = 0;
  console.log("CLEANUP: in-memory synthetic records, alert ledger, and captured payloads cleared");
}
