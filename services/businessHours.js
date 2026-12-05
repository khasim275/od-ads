const IST_OFFSET_MINUTES = 330;

function toIstParts(date) {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) throw new Error("Invalid date.");
  const shifted = new Date(value.getTime() + IST_OFFSET_MINUTES * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes()
  };
}

function settingsWithDefaults(settings = {}) {
  return {
    businessDays: settings.businessDays || [1, 2, 3, 4, 5, 6],
    startMinutes: settings.startMinutes ?? 9 * 60,
    endMinutes: settings.endMinutes ?? 20 * 60
  };
}

export function isOpen(date, settings = {}) {
  const value = settingsWithDefaults(settings);
  const parts = toIstParts(date);
  return value.businessDays.includes(parts.weekday) &&
    parts.minutes >= value.startMinutes && parts.minutes < value.endMinutes;
}

export function addBusinessMinutes(start, minutes, settings = {}) {
  if (!Number.isInteger(minutes) || minutes < 0) throw new Error("minutes must be a non-negative integer.");
  const value = settingsWithDefaults(settings);
  let cursor = new Date(start);
  let remaining = minutes;
  let guard = 0;
  while (remaining > 0) {
    if (isOpen(cursor, value)) remaining -= 1;
    cursor = new Date(cursor.getTime() + 60_000);
    guard += 1;
    if (guard > 14 * 24 * 60) throw new Error("Business-minute calculation exceeded 14 days.");
  }
  return cursor;
}

export function businessMinutesBetween(from, to, settings = {}) {
  let cursor = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime())) throw new Error("Invalid date.");
  if (end <= cursor) return 0;
  const value = settingsWithDefaults(settings);
  let total = 0;
  while (cursor < end) {
    if (isOpen(cursor, value)) total += 1;
    cursor = new Date(cursor.getTime() + 60_000);
    if (total > 14 * 24 * 60) break;
  }
  return total;
}

export function formatPromise(now = new Date(), settings = {}) {
  const value = settingsWithDefaults(settings);
  const parts = toIstParts(now);
  const end = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0) - IST_OFFSET_MINUTES * 60_000);
  const target = isOpen(now, value) ? new Date(now) : addBusinessMinutes(end, value.startMinutes, value);
  const targetParts = toIstParts(target);
  const hour = targetParts.minutes / 60;
  const minute = targetParts.minutes % 60;
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  const time = `${displayHour}:${String(minute).padStart(2, "0")} ${suffix}`;
  const sameDay = targetParts.year === parts.year && targetParts.month === parts.month && targetParts.day === parts.day;
  if (sameDay) return `We'll reply by ${time} today.`;
  const date = new Date(Date.UTC(targetParts.year, targetParts.month - 1, targetParts.day));
  const weekday = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" }).format(date);
  return `We'll reply by ${time} on ${weekday}.`;
}
