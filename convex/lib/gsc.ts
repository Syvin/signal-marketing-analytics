import { z } from "zod";

import type { DateRange } from "./dates";
import { bearer, requestJson } from "./fetchJson";

/**
 * Search Console Search Analytics.
 *
 * The thing to know about this API is that it is not a real-time source and
 * never pretends to be: data finalises roughly three days back, so any window
 * ending today is partial and will grow after you look at it. `searchWindow` in
 * `dates.ts` is the only place that lag is encoded, and every caller here takes
 * the range it produces.
 *
 * `ctr` arrives as a fraction (0.042) and `position` as an average rank where
 * lower is better — the one metric in this entire app where down is good. The UI
 * marks it `deltaDirection="up-bad"` for that reason.
 */

const HOST = "https://searchconsole.googleapis.com/webmasters/v3";

const searchAnalyticsResponse = z.object({
  rows: z
    .array(
      z.object({
        keys: z.array(z.string()).optional(),
        clicks: z.number().optional(),
        impressions: z.number().optional(),
        ctr: z.number().optional(),
        position: z.number().optional(),
      }),
    )
    .optional(),
});

export type SearchRow = {
  readonly key: string;
  readonly clicks: number;
  readonly impressions: number;
  readonly ctr: number;
  readonly position: number;
};

async function queryAnalytics(
  token: string,
  siteUrl: string,
  body: Record<string, unknown>,
): Promise<SearchRow[]> {
  // A domain property is spelled `sc-domain:example.com` and the colon must be
  // percent-encoded or the path resolves to a different (non-existent) site.
  const encoded = encodeURIComponent(siteUrl);
  const payload = await requestJson(
    `${HOST}/sites/${encoded}/searchAnalytics/query`,
    searchAnalyticsResponse,
    "Search Console searchAnalytics",
    { method: "POST", headers: bearer(token), body },
  );

  const rows: SearchRow[] = [];
  for (const row of payload.rows ?? []) {
    const key = row.keys?.[0];
    if (key === undefined) continue;
    rows.push({
      key,
      clicks: row.clicks ?? 0,
      impressions: row.impressions ?? 0,
      ctr: row.ctr ?? 0,
      position: row.position ?? 0,
    });
  }
  return rows;
}

export function fetchSearchDaily(
  token: string,
  siteUrl: string,
  range: DateRange,
): Promise<SearchRow[]> {
  return queryAnalytics(token, siteUrl, {
    startDate: range.start,
    endDate: range.end,
    dimensions: ["date"],
    rowLimit: 1000,
    // `web` only: image and video results answer a different question and would
    // inflate impressions against a site that has neither strategy.
    type: "web",
  });
}

export function fetchSearchTerms(
  token: string,
  siteUrl: string,
  range: DateRange,
  dimension: "query" | "page",
  rowLimit = 100,
): Promise<SearchRow[]> {
  return queryAnalytics(token, siteUrl, {
    startDate: range.start,
    endDate: range.end,
    dimensions: [dimension],
    rowLimit,
    type: "web",
  });
}
