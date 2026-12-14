import { z } from "zod";

import type { DateRange } from "./dates";
import { bearer, requestJson } from "./fetchJson";

/**
 * GA4 Data API.
 *
 * Three things this wrapper normalises, each of which is a real trap:
 *
 *  - **Dates come back as `20260901`.** Converted to ISO here so nothing
 *    downstream has to know GA4's format.
 *  - **Every metric value is a string.** `"1234"`, and `"12.5"` for durations.
 *    Coerced at the boundary.
 *  - **`(other)` is a real row.** GA4 collapses low-volume dimension values into
 *    a row literally named `(other)` once cardinality limits bite. It is kept,
 *    not dropped: dropping it would make the channel breakdown quietly fail to
 *    sum to the site total, which is worse than an honest bucket.
 */

const HOST = "https://analyticsdata.googleapis.com/v1beta";

const runReportResponse = z.object({
  dimensionHeaders: z.array(z.object({ name: z.string() })).optional(),
  metricHeaders: z.array(z.object({ name: z.string() })).optional(),
  rows: z
    .array(
      z.object({
        dimensionValues: z
          .array(z.object({ value: z.string().optional() }))
          .optional(),
        metricValues: z
          .array(z.object({ value: z.string().optional() }))
          .optional(),
      }),
    )
    .optional(),
  /** Set when GA4 has applied sampling or thresholding — worth surfacing, not hiding. */
  metadata: z
    .object({ dataLossFromOtherRow: z.boolean().optional() })
    .optional(),
});

export type ReportRow = {
  readonly dimensions: readonly string[];
  readonly metrics: Readonly<Record<string, number>>;
};

export type Report = {
  readonly rows: readonly ReportRow[];
  readonly dataLossFromOtherRow: boolean;
};

/** `20260901` -> `2026-09-01`. GA4's `date` dimension has no separators. */
export function ga4DateToIso(value: string): string | null {
  if (!/^\d{8}$/.test(value)) return null;
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

export async function runReport(
  token: string,
  propertyId: string,
  options: {
    readonly range: DateRange;
    readonly dimensions: readonly string[];
    readonly metrics: readonly string[];
    readonly limit?: number;
    readonly orderByMetric?: string;
  },
): Promise<Report> {
  const bareProperty = propertyId.replace(/^properties\//, "");

  const body: Record<string, unknown> = {
    dateRanges: [
      { startDate: options.range.start, endDate: options.range.end },
    ],
    dimensions: options.dimensions.map((name) => ({ name })),
    metrics: options.metrics.map((name) => ({ name })),
    limit: String(options.limit ?? 10_000),
    keepEmptyRows: false,
  };
  if (options.orderByMetric !== undefined) {
    body.orderBys = [
      { metric: { metricName: options.orderByMetric }, desc: true },
    ];
  }

  const payload = await requestJson(
    `${HOST}/properties/${bareProperty}:runReport`,
    runReportResponse,
    "GA4 runReport",
    { method: "POST", headers: bearer(token), body },
  );

  const metricNames = (payload.metricHeaders ?? []).map(
    (header) => header.name,
  );

  const rows: ReportRow[] = (payload.rows ?? []).map((row) => {
    const metrics: Record<string, number> = {};
    (row.metricValues ?? []).forEach((metric, index) => {
      const name = metricNames[index];
      if (name === undefined) return;
      const parsed = Number(metric.value ?? "0");
      metrics[name] = Number.isFinite(parsed) ? parsed : 0;
    });
    return {
      dimensions: (row.dimensionValues ?? []).map(
        (dimension) => dimension.value ?? "",
      ),
      metrics,
    };
  });

  return {
    rows,
    dataLossFromOtherRow: payload.metadata?.dataLossFromOtherRow ?? false,
  };
}

/** The metric set behind the Website page. `keyEvents` is GA4's successor to conversions. */
export const SITE_METRICS = [
  "sessions",
  "totalUsers",
  "newUsers",
  "engagedSessions",
  "averageSessionDuration",
  "keyEvents",
] as const;

export type SiteDailyRow = {
  readonly date: string;
  readonly sessions: number;
  readonly totalUsers: number;
  readonly newUsers: number;
  readonly engagedSessions: number;
  readonly averageSessionDuration: number;
  readonly keyEvents: number;
};

export async function fetchSiteDaily(
  token: string,
  propertyId: string,
  range: DateRange,
): Promise<SiteDailyRow[]> {
  const report = await runReport(token, propertyId, {
    range,
    dimensions: ["date"],
    metrics: [...SITE_METRICS],
  });

  const rows: SiteDailyRow[] = [];
  for (const row of report.rows) {
    const raw = row.dimensions[0];
    if (raw === undefined) continue;
    const date = ga4DateToIso(raw);
    if (date === null) continue;
    rows.push({
      date,
      sessions: row.metrics.sessions ?? 0,
      totalUsers: row.metrics.totalUsers ?? 0,
      newUsers: row.metrics.newUsers ?? 0,
      engagedSessions: row.metrics.engagedSessions ?? 0,
      averageSessionDuration: row.metrics.averageSessionDuration ?? 0,
      keyEvents: row.metrics.keyEvents ?? 0,
    });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

export type ChannelDailyRow = {
  readonly date: string;
  readonly channel: string;
  readonly sessions: number;
  readonly totalUsers: number;
  readonly keyEvents: number;
};

export async function fetchChannelDaily(
  token: string,
  propertyId: string,
  range: DateRange,
): Promise<ChannelDailyRow[]> {
  const report = await runReport(token, propertyId, {
    range,
    dimensions: ["date", "sessionDefaultChannelGroup"],
    metrics: ["sessions", "totalUsers", "keyEvents"],
  });

  const rows: ChannelDailyRow[] = [];
  for (const row of report.rows) {
    const rawDate = row.dimensions[0];
    const channel = row.dimensions[1];
    if (rawDate === undefined || channel === undefined) continue;
    const date = ga4DateToIso(rawDate);
    if (date === null) continue;
    rows.push({
      date,
      channel: channel === "" ? "Unassigned" : channel,
      sessions: row.metrics.sessions ?? 0,
      totalUsers: row.metrics.totalUsers ?? 0,
      keyEvents: row.metrics.keyEvents ?? 0,
    });
  }
  return rows;
}

export type LandingPageRow = {
  readonly path: string;
  readonly sessions: number;
  readonly totalUsers: number;
  readonly keyEvents: number;
};

export async function fetchLandingPages(
  token: string,
  propertyId: string,
  range: DateRange,
  limit = 50,
): Promise<LandingPageRow[]> {
  const report = await runReport(token, propertyId, {
    range,
    dimensions: ["landingPagePlusQueryString"],
    metrics: ["sessions", "totalUsers", "keyEvents"],
    orderByMetric: "sessions",
    limit,
  });

  const rows: LandingPageRow[] = [];
  for (const row of report.rows) {
    const path = row.dimensions[0];
    if (path === undefined || path === "") continue;
    rows.push({
      path,
      sessions: row.metrics.sessions ?? 0,
      totalUsers: row.metrics.totalUsers ?? 0,
      keyEvents: row.metrics.keyEvents ?? 0,
    });
  }
  return rows;
}
