import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, query, requestJson } from "@convex/lib/fetchJson";
import { fetchDailyMetrics } from "@convex/lib/gbp";
import { ga4DateToIso } from "@convex/lib/ga4";
import { isBookedStage } from "@convex/lib/ghl";
import { bucketDate, toDailyRows, type InsightsResult } from "@convex/lib/meta";
import { z } from "zod";

afterEach(() => {
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ Meta */

describe("Meta bucketDate", () => {
  it("shifts a period=day bucket back to the day it describes", () => {
    // Graph stamps a daily value with the END of the period. The bucket labelled
    // the 2nd is Monday the 1st, and storing it under the label would put every
    // Meta number in this app 24 hours out of step with Meta's own reporting.
    expect(bucketDate("2026-09-02T07:00:00+0000")).toBe("2026-09-01");
  });

  it("handles a bucket that crosses a month boundary", () => {
    expect(bucketDate("2026-09-01T07:00:00+0000")).toBe("2026-08-31");
  });

  it("returns null rather than an invalid date", () => {
    expect(bucketDate("not a timestamp")).toBeNull();
  });
});

describe("Meta toDailyRows", () => {
  it("collapses per-metric series into one row per day", () => {
    const result: InsightsResult = {
      unavailable: [],
      series: [
        {
          column: "reach",
          points: new Map([
            ["2026-09-01", 100],
            ["2026-09-02", 120],
          ]),
        },
        { column: "impressions", points: new Map([["2026-09-01", 250]]) },
      ],
    };

    expect(toDailyRows(result)).toEqual([
      { date: "2026-09-01", values: { reach: 100, impressions: 250 } },
      // The 2nd has no impressions value, and the key is ABSENT rather than 0 —
      // a metric Meta did not report is not the same fact as a quiet day.
      { date: "2026-09-02", values: { reach: 120 } },
    ]);
  });

  it("returns days in ascending order", () => {
    const result: InsightsResult = {
      unavailable: [],
      series: [
        {
          column: "reach",
          points: new Map([
            ["2026-09-03", 3],
            ["2026-09-01", 1],
            ["2026-09-02", 2],
          ]),
        },
      ],
    };
    expect(toDailyRows(result).map((row) => row.date)).toEqual([
      "2026-09-01",
      "2026-09-02",
      "2026-09-03",
    ]);
  });
});

/* ------------------------------------------------------------------- GA4 */

describe("ga4DateToIso", () => {
  it("converts GA4's separator-free date", () => {
    expect(ga4DateToIso("20260901")).toBe("2026-09-01");
  });

  it("rejects anything else rather than producing a broken date", () => {
    expect(ga4DateToIso("2026-09-01")).toBeNull();
    expect(ga4DateToIso("(other)")).toBeNull();
  });
});

/* ------------------------------------------------------------------- GBP */

function mockJson(payload: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolve(
            new Response(JSON.stringify(payload), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }),
    ),
  );
}

describe("GBP fetchDailyMetrics", () => {
  it("fills a day the API omitted with an explicit zero", async () => {
    // The Performance API drops `value` entirely for a zero day. Left as a hole,
    // a chart would interpolate across it and a monthly total would under-count.
    mockJson({
      multiDailyMetricTimeSeries: [
        {
          dailyMetricTimeSeries: [
            {
              dailyMetric: "CALL_CLICKS",
              timeSeries: {
                datedValues: [
                  { date: { year: 2026, month: 9, day: 1 }, value: "4" },
                  { date: { year: 2026, month: 9, day: 3 }, value: "2" },
                ],
              },
            },
          ],
        },
      ],
    });

    const rows = await fetchDailyMetrics("token", "locations/1", {
      start: "2026-09-01",
      end: "2026-09-03",
    });

    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.callClicks)).toEqual([4, 0, 2]);
  });

  it("coerces the int64-as-string values the API returns", async () => {
    mockJson({
      multiDailyMetricTimeSeries: [
        {
          dailyMetricTimeSeries: [
            {
              dailyMetric: "WEBSITE_CLICKS",
              timeSeries: {
                datedValues: [{ date: { year: 2026, month: 9, day: 1 }, value: "1234" }],
              },
            },
          ],
        },
      ],
    });

    const rows = await fetchDailyMetrics("token", "locations/1", {
      start: "2026-09-01",
      end: "2026-09-01",
    });
    expect(rows[0]?.websiteClicks).toBe(1234);
  });

  it("ignores a metric Google added that this app does not model", async () => {
    mockJson({
      multiDailyMetricTimeSeries: [
        {
          dailyMetricTimeSeries: [
            {
              dailyMetric: "BUSINESS_FOOD_ORDERS",
              timeSeries: {
                datedValues: [{ date: { year: 2026, month: 9, day: 1 }, value: "9" }],
              },
            },
          ],
        },
      ],
    });

    const rows = await fetchDailyMetrics("token", "locations/1", {
      start: "2026-09-01",
      end: "2026-09-01",
    });
    // A painting contractor takes no food orders; the row survives, zero-filled.
    expect(rows[0]?.callClicks).toBe(0);
  });

  it("returns a full window even when the API returns nothing at all", async () => {
    mockJson({});
    const rows = await fetchDailyMetrics("token", "locations/1", {
      start: "2026-09-01",
      end: "2026-09-05",
    });
    expect(rows).toHaveLength(5);
  });
});

/* ------------------------------------------------------------------- GHL */

describe("isBookedStage", () => {
  it("matches the real stage names in the business's pipelines", () => {
    // Matched on NAME rather than id on purpose: stage ids change whenever
    // someone reorganises a pipeline in the GoHighLevel UI, and they will.
    expect(isBookedStage("📅 Estimate Scheduled")).toBe(true);
    expect(isBookedStage("Initial Call - Booked")).toBe(true);
    expect(isBookedStage("Consultation - Call Booked")).toBe(true);
    expect(isBookedStage("Proposal Sent")).toBe(true);
    expect(isBookedStage("🏠Project Scheduled")).toBe(true);
  });

  it("does not match stages before an estimate exists", () => {
    expect(isBookedStage("🏃🏻‍♂️ New lead")).toBe(false);
    expect(isBookedStage("FU_D7")).toBe(false);
    expect(isBookedStage("Hot Leads (Responses)")).toBe(false);
    expect(isBookedStage("👎 Not Interested")).toBe(false);
  });
});

/* ------------------------------------------------------------- fetchJson */

describe("query string builder", () => {
  it("drops undefined rather than serialising the word", () => {
    expect(query({ a: 1, b: undefined, c: "x" })).toBe("?a=1&c=x");
  });

  it("returns an empty string when everything is undefined", () => {
    expect(query({ a: undefined })).toBe("");
  });
});

describe("requestJson", () => {
  const schema = z.object({ ok: z.boolean() });

  it("parses a good response", async () => {
    mockJson({ ok: true });
    await expect(requestJson("https://example.test", schema, "test")).resolves.toEqual({
      ok: true,
    });
  });

  it("throws ApiError with the body attached on a 4xx", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("nope", { status: 403 }))),
    );
    await expect(requestJson("https://example.test", schema, "test")).rejects.toBeInstanceOf(
      ApiError,
    );
  });

  it("does not retry a 4xx", async () => {
    const spy = vi.fn(() => Promise.resolve(new Response("nope", { status: 400 })));
    vi.stubGlobal("fetch", spy);
    await expect(requestJson("https://example.test", schema, "test")).rejects.toThrow();
    // Retrying a bad request is just a slower bad request.
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("retries a 5xx and succeeds", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        calls += 1;
        return Promise.resolve(
          calls === 1
            ? new Response("boom", { status: 503 })
            : new Response(JSON.stringify({ ok: true }), { status: 200 }),
        );
      }),
    );
    await expect(requestJson("https://example.test", schema, "test")).resolves.toEqual({
      ok: true,
    });
    expect(calls).toBe(2);
  });

  it("fails loudly when the shape changes, rather than returning undefined", async () => {
    mockJson({ ok: "yes" });
    await expect(requestJson("https://example.test", schema, "test")).rejects.toThrow(
      /unexpected shape/,
    );
  });

  it("classifies an auth failure distinctly from a rate limit", () => {
    expect(new ApiError("e", 401, "").isAuthFailure).toBe(true);
    expect(new ApiError("e", 403, "").isAuthFailure).toBe(true);
    expect(new ApiError("e", 429, "").isRateLimit).toBe(true);
    expect(new ApiError("e", 429, "").isAuthFailure).toBe(false);
  });
});
