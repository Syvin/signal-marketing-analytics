const COMPACT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const PLAIN = new Intl.NumberFormat("en-US");
const PERCENT_1 = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});

export function formatNumber(value: number): string {
  return PLAIN.format(value);
}

/** Axis ticks and dense table cells — 12,400 becomes 12.4K. */
export function formatCompact(value: number): string {
  return Math.abs(value) < 1000 ? PLAIN.format(value) : COMPACT.format(value);
}

/** `ratio` is a fraction (0.0421 -> "4.2%"), which is how GSC reports CTR. */
export function formatRatio(ratio: number): string {
  return PERCENT_1.format(ratio);
}

/** `percent` is already scaled (4.21 -> "+4.2%"). Signed, for deltas. */
export function formatDeltaPercent(percent: number): string {
  const sign = percent > 0 ? "+" : "";
  return `${sign}${percent.toFixed(1)}%`;
}

export function formatPosition(position: number): string {
  return position === 0 ? "—" : position.toFixed(1);
}

/** `YYYY-MM-DD` -> "Aug 6". Parsed as UTC so a local timezone cannot shift the day. */
export function formatDayLabel(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return isoDate;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const RELATIVE = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });
const UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ["year", 31_536_000_000],
  ["month", 2_592_000_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

export function formatRelative(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "Never";
  const diff = ms - Date.now();
  for (const [unit, size] of UNITS) {
    if (Math.abs(diff) >= size) {
      return RELATIVE.format(Math.round(diff / size), unit);
    }
  }
  return "Just now";
}

/** `sc-domain:urb.shop` and `https://www.urb.shop/` both read as `urb.shop`. */
export function prettyHost(value: string): string {
  return value
    .replace(/^sc-domain:/, "")
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/$/, "");
}
