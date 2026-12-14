/**
 * Noticing that something changed, without crying wolf.
 *
 * A dashboard nobody opens is worth nothing, and the thing that makes people stop
 * opening one is alerts that are usually wrong. the business's volumes are small — a
 * handful of leads a day, a few thousand impressions — and small numbers are
 * noisy: going from 2 leads to 5 is +150% and means nothing.
 *
 * Three guards, all pure functions of the series:
 *
 *  1. **A floor.** Below `minimumBaseline` no anomaly is raised at all, whatever
 *     the percentage. This is what kills the 2-to-5-leads alert.
 *  2. **A trailing baseline, not yesterday.** Compared against the mean of the
 *     preceding `window` days, so one quiet Sunday is not an emergency.
 *  3. **Enough history.** Fewer than `window` prior days and the answer is "not
 *     enough history", never a guess.
 */

import { mean } from "./deltas";

export type AnomalyKind = "spike" | "drop";
export type AnomalySeverity = "info" | "warning" | "critical";

export type Anomaly = {
  readonly date: string;
  readonly kind: AnomalyKind;
  readonly severity: AnomalySeverity;
  readonly value: number;
  readonly baseline: number;
  readonly changePercent: number;
};

export type DetectorOptions = {
  /** Days of history the baseline averages over. */
  readonly window: number;
  /** Below this baseline, the series is too small for a percentage to mean anything. */
  readonly minimumBaseline: number;
  /** Percentage deviation that opens a warning, and then a critical. */
  readonly warningPercent: number;
  readonly criticalPercent: number;
};

/**
 * Defaults tuned for a single small business rather than an agency fleet. The
 * baseline floor of 20 is the important one: it is roughly where a day's
 * impressions stop being a coin flip.
 */
export const DEFAULT_OPTIONS: DetectorOptions = {
  window: 14,
  minimumBaseline: 20,
  warningPercent: 40,
  criticalPercent: 65,
};

export type Point = { readonly date: string; readonly value: number };

export function detectAnomalies(
  series: readonly Point[],
  options: DetectorOptions = DEFAULT_OPTIONS,
): Anomaly[] {
  const window = Math.max(options.window, 2);
  const found: Anomaly[] = [];

  for (let index = window; index < series.length; index += 1) {
    const point = series[index];
    if (point === undefined) continue;

    const baseline = mean(
      series.slice(index - window, index).map((p) => p.value),
    );
    if (baseline < options.minimumBaseline) continue;

    const changePercent = ((point.value - baseline) / baseline) * 100;
    const magnitude = Math.abs(changePercent);
    if (magnitude < options.warningPercent) continue;

    found.push({
      date: point.date,
      kind: changePercent > 0 ? "spike" : "drop",
      severity: magnitude >= options.criticalPercent ? "critical" : "warning",
      value: point.value,
      baseline: Math.round(baseline * 10) / 10,
      changePercent: Math.round(changePercent * 10) / 10,
    });
  }

  return found;
}

/**
 * A run of days with no leads at all, which is the one signal this business
 * genuinely needs pushed at it. Silence is not an anomaly in the statistical
 * sense — there is no spike to detect — so it gets its own detector.
 *
 * It only fires once the business is normally producing leads: `minimumDailyMean`
 * over the comparison history, so a brand-new deployment with no data does not
 * greet its owner with a crisis.
 */
export type DroughtOptions = {
  readonly consecutiveDays: number;
  readonly historyDays: number;
  readonly minimumDailyMean: number;
};

export const DEFAULT_DROUGHT: DroughtOptions = {
  consecutiveDays: 4,
  historyDays: 28,
  minimumDailyMean: 0.5,
};

export type Drought = {
  readonly since: string;
  readonly days: number;
  readonly usualDailyMean: number;
};

export function detectLeadDrought(
  series: readonly Point[],
  options: DroughtOptions = DEFAULT_DROUGHT,
): Drought | null {
  if (series.length < options.consecutiveDays) return null;

  let trailingZeros = 0;
  for (let index = series.length - 1; index >= 0; index -= 1) {
    if (series[index]?.value !== 0) break;
    trailingZeros += 1;
  }
  if (trailingZeros < options.consecutiveDays) return null;

  const historyEnd = series.length - trailingZeros;
  const history = series.slice(
    Math.max(0, historyEnd - options.historyDays),
    historyEnd,
  );
  if (history.length === 0) return null;

  const usual = mean(history.map((point) => point.value));
  if (usual < options.minimumDailyMean) return null;

  const first = series[series.length - trailingZeros];
  if (first === undefined) return null;

  return {
    since: first.date,
    days: trailingZeros,
    usualDailyMean: Math.round(usual * 100) / 100,
  };
}

/**
 * How stale a source's data is, in whole days.
 *
 * Freshness is checked against the newest row a source actually wrote, not
 * against whether the cron ran: a sync that completes successfully while the
 * upstream API returns nothing is exactly the failure this is for, and it looks
 * like success everywhere else.
 */
export type Freshness = {
  readonly latestDate: string | null;
  readonly daysBehind: number | null;
  readonly stale: boolean;
};

export function freshness(
  latestDate: string | null,
  expectedDate: string,
  toleranceDays: number,
): Freshness {
  if (latestDate === null) {
    return { latestDate: null, daysBehind: null, stale: true };
  }
  const behind = Math.round(
    (Date.parse(`${expectedDate}T00:00:00Z`) -
      Date.parse(`${latestDate}T00:00:00Z`)) /
      86_400_000,
  );
  return {
    latestDate,
    daysBehind: behind,
    stale: behind > toleranceDays,
  };
}
