import { formatCompact, formatDayLabel } from "@/lib/format";

/**
 * Shared chart chrome. Every chart in the app imports from here so gridlines,
 * axes, tick density and time formatting are identical everywhere — that
 * consistency is what makes a fleet dashboard scannable.
 *
 * Grid and axes are SOLID hairlines one shade off the surface. Dashing is
 * reserved for a computed reference series (the traffic baseline), where it
 * carries meaning; a dashed gridline just reads as noise.
 */

export const GRID = {
  stroke: "var(--chart-grid)",
  vertical: false,
} as const;

export const AXIS = {
  stroke: "var(--chart-axis)",
  tickLine: false,
  axisLine: false,
  tickMargin: 8,
  minTickGap: 24,
  className: "fill-muted-foreground tabular",
} as const;

/** 2px strokes; recharts defaults to a heavier line than the marks spec allows. */
export const LINE_WIDTH = 2;

/** Overlapping markers get a 2px surface ring instead of a hairline border. */
export const MARKER = {
  r: 4,
  strokeWidth: 2,
  stroke: "var(--card)",
} as const;

export const formatAxisDate = formatDayLabel;
export const formatAxisNumber = formatCompact;

/**
 * Recharts hands tooltip/axis callbacks `unknown`-ish values. Narrow once here
 * rather than casting at every call site.
 */
export function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}
