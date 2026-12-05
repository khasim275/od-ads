const IST = "Asia/Kolkata";

export function now() { return new Date(); }

export function istParts(value = now()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError("Invalid date value.");
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date).reduce((parts, part) => ({ ...parts, [part.type]: part.value }), {});
}

export function istDate(value = now()) { const parts = istParts(value); return `${parts.year}-${parts.month}-${parts.day}`; }
export function isValidDate(value) { const date = value instanceof Date ? value : new Date(value); return Number.isFinite(date.getTime()); }
