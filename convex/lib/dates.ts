/**
 * Day arithmetic, in UTC, as pure functions.
 *
 * Every date in this app is an ISO `YYYY-MM-DD` string and every conversion runs
 * through here. The reason is not tidiness: GA4 reports in the property's
 * timezone, Search Console in UTC (lagging ~3 days), Meta in the ad account's
 * timezone and GoHighLevel in America/New_York. If each client did its own
 * `new Date()` slicing, those five interpretations of "yesterday" would quietly
 * disagree and the funnel would compare a Tuesday against a Monday.
 *
 * `nowMs` is injected everywhere rather than read inside, so boundary behaviour —
 * month ends, leap days, DST weekends — is unit-testable on any day of the year
 * instead of only reproducible on the day it breaks.
 */

export const DAY_MS = 86_400_000;

/** Search Console finalises data roughly three days back. */
export const GSC_LAG_DAYS = 3;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && toIsoDate(ms) === value;
}

export function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function fromIsoDate(date: string): number {
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(ms)) {
    throw new Error(`Not an ISO date: "${date}"`);
  }
  return ms;
}

export function addDays(date: string, days: number): string {
  return toIsoDate(fromIsoDate(date) + days * DAY_MS);
}

/** Inclusive of both ends: `daysBetween("2026-01-01", "2026-01-01")` is 1. */
export function daysBetween(start: string, end: string): number {
  return Math.round((fromIsoDate(end) - fromIsoDate(start)) / DAY_MS) + 1;
}

/** UTC midnight of the day containing `nowMs`. */
export function today(nowMs: number): string {
  return toIsoDate(nowMs);
}

export type DateRange = { readonly start: string; readonly end: string };

/**
 * The window a daily sync asks each source for: `days` ending yesterday.
 *
 * It ends yesterday, not today, because a partial day is the single most common
 * cause of a chart that looks like a cliff every morning. The last complete day
 * is the last day worth storing.
 */
export function syncWindow(nowMs: number, days: number): DateRange {
  const end = addDays(today(nowMs), -1);
  return { start: addDays(end, -(Math.max(days, 1) - 1)), end };
}

/** As `syncWindow`, shifted back by Search Console's finalisation lag. */
export function searchWindow(nowMs: number, days: number): DateRange {
  const end = addDays(today(nowMs), -GSC_LAG_DAYS);
  return { start: addDays(end, -(Math.max(days, 1) - 1)), end };
}

/**
 * A window and the equal-length window immediately before it — the shape every
 * "vs. previous period" number in the app is built from.
 *
 * Equal-length and immediately-preceding is a deliberate choice over
 * same-period-last-month: for a painting contractor the comparison that means
 * something is against the weeks just gone, not against a calendar boundary the
 * weather did not observe.
 */
export type ComparisonWindow = {
  readonly current: DateRange;
  readonly previous: DateRange;
  readonly days: number;
};

export function comparisonWindow(end: string, days: number): ComparisonWindow {
  const span = Math.max(days, 1);
  const current = { start: addDays(end, -(span - 1)), end };
  const previousEnd = addDays(current.start, -1);
  return {
    current,
    previous: { start: addDays(previousEnd, -(span - 1)), end: previousEnd },
    days: span,
  };
}

/** Every date in the range, inclusive. Used to pad gaps so a chart shows the gap. */
export function eachDay(range: DateRange): string[] {
  const out: string[] = [];
  const total = daysBetween(range.start, range.end);
  for (let index = 0; index < total; index += 1) {
    out.push(addDays(range.start, index));
  }
  return out;
}

export function withinRange(date: string, range: DateRange): boolean {
  return date >= range.start && date <= range.end;
}

/** Meta's insights endpoints take Unix seconds, not ISO dates. */
export function toUnixSeconds(date: string): number {
  return Math.floor(fromIsoDate(date) / 1000);
}
