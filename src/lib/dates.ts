/**
 * Date helpers.
 *
 * Business dates (invoice date, payment date, price effective dates) are stored
 * as PostgreSQL `date` columns and represented in JS as UTC midnight. Timestamps
 * are stored as timestamptz. "Today" is resolved in Asia/Kolkata (IST) so the
 * business day is correct regardless of where the server runs.
 */

export const IST_TIME_ZONE = "Asia/Kolkata";

function indiaParts(date: Date = new Date()): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { year: get("year"), month: get("month"), day: get("day") };
}

export function toDateOnly(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function parseDateInput(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`Invalid date: ${value}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`Invalid date: ${value}`);
  }
  return date;
}

export function isValidDateInput(value: string): boolean {
  try {
    parseDateInput(value);
    return true;
  } catch {
    return false;
  }
}

export function formatDateInput(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Today's business date in India, as UTC midnight. */
export function todayDate(): Date {
  const { year, month, day } = indiaParts();
  return new Date(Date.UTC(year, month - 1, day));
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function addMonths(date: Date, months: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
}

export function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function monthRange(date: Date): { start: Date; endExclusive: Date } {
  return {
    start: startOfMonth(date),
    endExclusive: addMonths(date, 1),
  };
}

/** Financial year label, e.g. "2026-27" (April–March by default). */
export function getFinancialYear(date: Date, startMonth = 4): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const startYear = month >= startMonth ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

export function getFinancialYearRange(financialYear: string, startMonth = 4): { start: Date; endExclusive: Date } {
  const match = /^(\d{4})-\d{2}$/.exec(financialYear);
  if (!match) throw new Error(`Invalid financial year: ${financialYear}`);
  const startYear = Number(match[1]);
  return {
    start: new Date(Date.UTC(startYear, startMonth - 1, 1)),
    endExclusive: new Date(Date.UTC(startYear + 1, startMonth - 1, 1)),
  };
}

/** Current financial year label for the business. */
export function currentFinancialYear(startMonth = 4): string {
  return getFinancialYear(todayDate(), startMonth);
}

export function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Inclusive list of month-start dates from `from` month to `to` month. */
export function eachMonth(from: Date, to: Date): Date[] {
  const months: Date[] = [];
  let cursor = startOfMonth(from);
  const last = startOfMonth(to);
  let guard = 0;
  while (cursor <= last && guard < 240) {
    months.push(cursor);
    cursor = addMonths(cursor, 1);
    guard += 1;
  }
  return months;
}

export function eachDate(from: Date, to: Date): Date[] {
  const dates: Date[] = [];
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 1100) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return dates;
}

/** Resolve a YYYY-MM-DD string or Date into a UTC-midnight business date. */
export function resolveBusinessDate(value: string | Date): Date {
  if (typeof value === "string") return parseDateInput(value.slice(0, 10));
  return toDateOnly(value);
}
