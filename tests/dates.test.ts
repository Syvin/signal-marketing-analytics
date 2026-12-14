import { describe, expect, it } from "vitest";

import {
  addDays,
  comparisonWindow,
  daysBetween,
  eachDay,
  fromIsoDate,
  isIsoDate,
  searchWindow,
  syncWindow,
  toIsoDate,
  toUnixSeconds,
  withinRange,
} from "@convex/lib/dates";

/**
 * These are the tests that matter most in the whole suite, because every other
 * number in the app is indexed by a date this module produced. An off-by-one
 * here does not throw — it silently compares Tuesday against Monday forever.
 */

describe("isIsoDate", () => {
  it("accepts a real date", () => {
    expect(isIsoDate("2026-09-12")).toBe(true);
  });

  it("rejects a date that parses but rolls over", () => {
    // `Date.parse` happily accepts this and returns 1 March. Round-tripping is
    // what catches it.
    expect(isIsoDate("2026-02-30")).toBe(false);
  });

  it("rejects the wrong shape", () => {
    expect(isIsoDate("2026-9-12")).toBe(false);
    expect(isIsoDate("12/09/2026")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });
});

describe("addDays", () => {
  it("crosses a month boundary", () => {
    expect(addDays("2026-08-31", 1)).toBe("2026-09-01");
  });

  it("crosses a year boundary backwards", () => {
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("handles a leap day", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
  });

  it("handles a non-leap February", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
});

describe("daysBetween", () => {
  it("is inclusive of both ends", () => {
    expect(daysBetween("2026-09-01", "2026-09-01")).toBe(1);
    expect(daysBetween("2026-09-01", "2026-09-07")).toBe(7);
  });

  it("is unaffected by a DST transition", () => {
    // US DST ends 1 November 2026. In local time that week has a 25-hour day;
    // in UTC it does not, which is the whole reason this module is UTC-only.
    expect(daysBetween("2026-10-30", "2026-11-03")).toBe(5);
  });
});

describe("syncWindow", () => {
  const noon = Date.parse("2026-09-12T12:00:00Z");

  it("ends yesterday, never today", () => {
    expect(syncWindow(noon, 7).end).toBe("2026-09-11");
  });

  it("spans exactly the requested number of days", () => {
    const window = syncWindow(noon, 14);
    expect(daysBetween(window.start, window.end)).toBe(14);
  });

  it("clamps a nonsensical length to one day", () => {
    const window = syncWindow(noon, 0);
    expect(window.start).toBe(window.end);
  });

  it("ends yesterday even one minute after midnight UTC", () => {
    expect(syncWindow(Date.parse("2026-09-12T00:01:00Z"), 7).end).toBe("2026-09-11");
  });
});

describe("searchWindow", () => {
  it("is shifted back by Search Console's three-day lag", () => {
    const window = searchWindow(Date.parse("2026-09-12T12:00:00Z"), 7);
    expect(window.end).toBe("2026-09-09");
    expect(daysBetween(window.start, window.end)).toBe(7);
  });

  it("always ends earlier than the GA4 window it is compared against", () => {
    const now = Date.parse("2026-09-12T12:00:00Z");
    expect(searchWindow(now, 7).end < syncWindow(now, 7).end).toBe(true);
  });
});

describe("comparisonWindow", () => {
  it("puts the previous window immediately before the current one", () => {
    const { current, previous } = comparisonWindow("2026-09-11", 7);
    expect(current).toEqual({ start: "2026-09-05", end: "2026-09-11" });
    expect(previous).toEqual({ start: "2026-08-29", end: "2026-09-04" });
  });

  it("gives both sides the same length", () => {
    for (const days of [1, 7, 28, 30, 90, 365]) {
      const { current, previous } = comparisonWindow("2026-03-01", days);
      expect(daysBetween(current.start, current.end)).toBe(days);
      expect(daysBetween(previous.start, previous.end)).toBe(days);
    }
  });

  it("leaves no gap and no overlap between the two windows", () => {
    const { current, previous } = comparisonWindow("2026-09-11", 28);
    expect(addDays(previous.end, 1)).toBe(current.start);
  });

  it("spans a leap day without changing length", () => {
    const { current, previous } = comparisonWindow("2028-03-05", 30);
    expect(daysBetween(current.start, current.end)).toBe(30);
    expect(daysBetween(previous.start, previous.end)).toBe(30);
  });
});

describe("eachDay", () => {
  it("returns every day inclusive", () => {
    expect(eachDay({ start: "2026-09-01", end: "2026-09-04" })).toEqual([
      "2026-09-01",
      "2026-09-02",
      "2026-09-03",
      "2026-09-04",
    ]);
  });

  it("returns a single day for a one-day range", () => {
    expect(eachDay({ start: "2026-09-01", end: "2026-09-01" })).toEqual(["2026-09-01"]);
  });
});

describe("withinRange", () => {
  const range = { start: "2026-09-01", end: "2026-09-30" };

  it("includes both endpoints", () => {
    expect(withinRange("2026-09-01", range)).toBe(true);
    expect(withinRange("2026-09-30", range)).toBe(true);
  });

  it("excludes outside", () => {
    expect(withinRange("2026-08-31", range)).toBe(false);
    expect(withinRange("2026-10-01", range)).toBe(false);
  });
});

describe("round trips", () => {
  it("toIsoDate and fromIsoDate are inverses", () => {
    const ms = fromIsoDate("2026-09-12");
    expect(toIsoDate(ms)).toBe("2026-09-12");
  });

  it("toUnixSeconds matches the epoch seconds of UTC midnight", () => {
    expect(toUnixSeconds("1970-01-02")).toBe(86_400);
  });

  it("rejects a malformed date loudly rather than returning NaN", () => {
    expect(() => fromIsoDate("not a date")).toThrow(/Not an ISO date/);
  });
});
