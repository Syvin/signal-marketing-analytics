/**
 * Period-over-period arithmetic.
 *
 * The whole file exists for one reason: percentage change from a base of zero is
 * undefined, and pretending otherwise is how dashboards end up reporting
 * "+∞%" or, worse, "+100%" on a week that went from 0 leads to 1.
 *
 * So `changePercent` returns `null` for that case and every caller is forced by
 * the type to decide what to render — the UI shows "new" rather than a number.
 */

export type Delta = {
  readonly current: number;
  readonly previous: number;
  readonly absolute: number;
  /** `null` when the previous period was zero: the change is real but unmeasurable as a ratio. */
  readonly percent: number | null;
};

export function changePercent(
  current: number,
  previous: number,
): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function delta(current: number, previous: number): Delta {
  return {
    current,
    previous,
    absolute: current - previous,
    percent: changePercent(current, previous),
  };
}

export function sum(values: readonly (number | undefined)[]): number {
  let total = 0;
  for (const value of values) {
    if (value !== undefined) total += value;
  }
  return total;
}

/**
 * Sums only where at least one value is present, so a metric a source never
 * returned stays `undefined` rather than collapsing to a confident 0.
 */
export function sumDefined(
  values: readonly (number | undefined)[],
): number | undefined {
  let total = 0;
  let seen = false;
  for (const value of values) {
    if (value !== undefined) {
      total += value;
      seen = true;
    }
  }
  return seen ? total : undefined;
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, value) => acc + value, 0) / values.length;
}

/**
 * Weighted average position/CTR: Search Console's `position` is per-impression,
 * so averaging the daily averages un-weighted over-counts quiet days.
 */
export function weightedMean(
  values: readonly { value: number; weight: number }[],
): number {
  let weighted = 0;
  let weight = 0;
  for (const entry of values) {
    weighted += entry.value * entry.weight;
    weight += entry.weight;
  }
  return weight === 0 ? 0 : weighted / weight;
}

/** Trailing mean over the preceding `window` points, used as a chart baseline. */
export function rollingAverage(
  values: readonly number[],
  window: number,
): (number | null)[] {
  const span = Math.max(window, 1);
  return values.map((_, index) => {
    if (index < span) return null;
    return mean(values.slice(index - span, index));
  });
}

/** Conversion between two funnel stages, as a fraction. `null` when the top is zero. */
export function conversionRate(top: number, bottom: number): number | null {
  if (top === 0) return null;
  return bottom / top;
}
