import { addBusinessMinutes, businessMinutesBetween, formatPromise, isOpen } from "../services/businessHours.js";

const settings = { businessDays: [1, 2, 3, 4, 5, 6], startMinutes: 9 * 60, endMinutes: 20 * 60 };
const cases = [
  ["open Monday midday", isOpen("2026-12-07T07:00:00Z", settings) === true],
  ["closed Sunday", isOpen("2026-12-06T07:00:00Z", settings) === false],
  ["closed before opening", isOpen("2026-12-07T03:00:00Z", settings) === false],
  ["add 60 minutes", addBusinessMinutes("2026-12-07T03:00:00Z", 60, settings).toISOString() === "2026-12-07T04:30:00.000Z"],
  ["count 30 open minutes", businessMinutesBetween("2026-12-07T03:00:00Z", "2026-12-07T04:00:00Z", settings) === 30],
  ["promise has reply text", formatPromise("2026-12-07T07:00:00Z", settings).startsWith("We'll reply by")]
];
for (const [name, passed] of cases) {
  if (!passed) throw new Error(`FAIL: ${name}`);
  console.info(`PASS: ${name}`);
}
