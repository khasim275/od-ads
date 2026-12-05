export function quoteIsExpired(validUntil, today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())) {
  return !validUntil || String(validUntil).slice(0, 10) < today;
}

export function quoteLink(token) { return process.env.PUBLIC_BASE_URL ? `${process.env.PUBLIC_BASE_URL.replace(/\/$/, "")}/q/${encodeURIComponent(token)}` : null; }
export function whatsappLink(message) { return `https://wa.me/918247447276?text=${encodeURIComponent(message)}`; }
