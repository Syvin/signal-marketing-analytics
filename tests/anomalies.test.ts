import { describe, expect, it } from "vitest";

import {
  DEFAULT_DROUGHT,
  DEFAULT_OPTIONS,
  detectAnomalies,
  detectLeadDrought,
  freshness,
  type Point,
} from "@convex/lib/anomalies";

function series(values: readonly number[], start = 1): Point[] {
  return values.map((value, index) => ({
    date: `2026-09-${String(start + index).padStart(2, "0")}`,
    value,
  }));
}

describe("detectAnomalies", () => {
  it("finds nothing in a flat series", () => {
    expect(detectAnomalies(series(Array<number>(20).fill(1000)))).toEqual([]);
  });

  it("finds nothing before there is enough history", () => {
    // 13 points with a 14-day window: no baseline exists yet, so the honest
    // answer is silence rather than a guess.
    const short = series([...Array<number>(12).fill(1000), 5000]);
    expect(detectAnomalies(short)).toEqual([]);
  });

  it("flags a genuine drop against the trailing baseline", () => {
    const points = series([...Array<number>(14).fill(1000), 300]);
    const found = detectAnomalies(points);
    expect(found).toHaveLength(1);
    expect(found[0]?.kind).toBe("drop");
    expect(found[0]?.severity).toBe("critical");
    expect(found[0]?.baseline).toBe(1000);
  });

  it("flags a spike", () => {
    const points = series([...Array<number>(14).fill(1000), 1600]);
    const found = detectAnomalies(points);
    expect(found[0]?.kind).toBe("spike");
    expect(found[0]?.severity).toBe("warning");
  });

  it("refuses to fire on small numbers, whatever the percentage", () => {
    // 2 leads to 5 is +150%, and it means nothing. This floor is the single most
    // important thing stopping the alert list from becoming noise.
    const points = series([...Array<number>(14).fill(2), 5]);
    expect(detectAnomalies(points)).toEqual([]);
  });

  it("still fires on small numbers if the floor is deliberately lowered", () => {
    const points = series([...Array<number>(14).fill(2), 5]);
    const found = detectAnomalies(points, { ...DEFAULT_OPTIONS, minimumBaseline: 1 });
    expect(found).toHaveLength(1);
  });

  it("does not let one quiet day set the baseline", () => {
    // A single zero inside an otherwise steady fortnight moves the mean by ~7%,
    // which must not be enough to call the following normal day a spike.
    const points = series([1000, 0, ...Array<number>(12).fill(1000), 1000]);
    expect(detectAnomalies(points)).toEqual([]);
  });

  it("reports the change as a rounded percentage", () => {
    const points = series([...Array<number>(14).fill(1000), 500]);
    expect(detectAnomalies(points)[0]?.changePercent).toBe(-50);
  });
});

describe("detectLeadDrought", () => {
  it("fires after four silent days for a business that normally has leads", () => {
    const points = series([...Array<number>(20).fill(2), 0, 0, 0, 0]);
    const drought = detectLeadDrought(points);
    expect(drought).not.toBeNull();
    expect(drought?.days).toBe(4);
    expect(drought?.usualDailyMean).toBe(2);
  });

  it("does not fire after three silent days", () => {
    const points = series([...Array<number>(20).fill(2), 0, 0, 0]);
    expect(detectLeadDrought(points)).toBeNull();
  });

  it("does not fire on a deployment that has never seen a lead", () => {
    // A fresh install must not greet its owner with a crisis about a business it
    // has no history for.
    expect(detectLeadDrought(series(Array<number>(30).fill(0)))).toBeNull();
  });

  it("does not fire for a business that is simply very quiet", () => {
    // Roughly one lead a fortnight: four empty days is a Tuesday, not an outage.
    const points = series([
      ...Array<number>(13).fill(0),
      1,
      ...Array<number>(13).fill(0),
      0,
      0,
      0,
      0,
    ]);
    expect(detectLeadDrought(points)).toBeNull();
  });

  it("names the first silent day, not the last", () => {
    const points = series([...Array<number>(20).fill(3), 0, 0, 0, 0]);
    // 20 leading days start at the 1st, so the first zero is the 21st.
    expect(detectLeadDrought(points)?.since).toBe("2026-09-21");
  });

  it("respects a custom threshold", () => {
    const points = series([...Array<number>(20).fill(2), 0, 0]);
    const drought = detectLeadDrought(points, { ...DEFAULT_DROUGHT, consecutiveDays: 2 });
    expect(drought?.days).toBe(2);
  });
});

describe("freshness", () => {
  it("counts whole days behind", () => {
    const state = freshness("2026-09-08", "2026-09-11", 2);
    expect(state.daysBehind).toBe(3);
    expect(state.stale).toBe(true);
  });

  it("is not stale inside the tolerance", () => {
    expect(freshness("2026-09-10", "2026-09-11", 2).stale).toBe(false);
  });

  it("treats never-written as stale, with no day count to report", () => {
    const state = freshness(null, "2026-09-11", 2);
    expect(state.stale).toBe(true);
    expect(state.daysBehind).toBeNull();
  });

  it("handles data that is ahead of expectation without going stale", () => {
    const state = freshness("2026-09-12", "2026-09-11", 2);
    expect(state.daysBehind).toBe(-1);
    expect(state.stale).toBe(false);
  });
});
