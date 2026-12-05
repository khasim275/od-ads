export function quoteIsExpired(validUntil, today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())) {
  return !validUntil || String(validUntil).slice(0, 10) < today;
}

export function quoteLink(token) { return process.env.PUBLIC_BASE_URL ? `${process.env.PUBLIC_BASE_URL.replace(/\/$/, "")}/q/${encodeURIComponent(token)}` : null; }
export function whatsappLink(message) {
  const digits = String(process.env.WHATSAPP_NUMBER || "918247447276").replace(/\D/g, "");
  const number = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
