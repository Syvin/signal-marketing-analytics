import { describe, expect, it } from "vitest";

import {
  changePercent,
  conversionRate,
  delta,
  mean,
  rollingAverage,
  sum,
  sumDefined,
  weightedMean,
} from "@convex/lib/deltas";

describe("changePercent", () => {
  it("computes an ordinary change", () => {
    expect(changePercent(150, 100)).toBe(50);
    expect(changePercent(50, 100)).toBe(-50);
  });

  it("returns null rather than Infinity when the base is zero", () => {
    // This is the whole reason the function exists. `(1 - 0) / 0` is Infinity,
    // and a dashboard that renders "+Infinity%" has lost the reader.
    expect(changePercent(1, 0)).toBeNull();
    expect(changePercent(0, 0)).toBeNull();
  });

  it("uses the magnitude of a negative base, so direction stays honest", () => {
    // Revenue swinging -100 to -50 is an improvement of 50%, not -50%.
    expect(changePercent(-50, -100)).toBe(50);
  });
});

describe("delta", () => {
  it("carries the absolute change alongside the percentage", () => {
    expect(delta(12, 8)).toEqual({
      current: 12,
      previous: 8,
      absolute: 4,
      percent: 50,
    });
  });

  it("still reports the absolute change when the percentage is undefined", () => {
    // Going from 0 leads to 3 has no percentage, but "+3" is exactly what the
    // reader needs, so it must survive.
    expect(delta(3, 0)).toEqual({
      current: 3,
      previous: 0,
      absolute: 3,
      percent: null,
    });
  });
});

describe("sumDefined", () => {
  it("stays undefined when nothing was reported", () => {
    expect(sumDefined([undefined, undefined])).toBeUndefined();
  });

  it("sums the present values when at least one exists", () => {
    // A metric Meta returned for five days of seven must not be scored as if the
    // other two were zero — but it must also not vanish.
    expect(sumDefined([10, undefined, 5])).toBe(15);
  });

  it("distinguishes a genuine zero from an absence", () => {
    expect(sumDefined([0])).toBe(0);
    expect(sumDefined([])).toBeUndefined();
  });

  it("differs from sum precisely in the all-undefined case", () => {
    expect(sum([undefined, undefined])).toBe(0);
    expect(sumDefined([undefined, undefined])).toBeUndefined();
  });
});

describe("weightedMean", () => {
  it("weights by impressions rather than treating every day equally", () => {
    // A day with one impression at rank 1 must not pull the average as hard as a
    // day with 999 impressions at rank 11.
    const weighted = weightedMean([
      { value: 1, weight: 1 },
      { value: 11, weight: 999 },
    ]);
    expect(weighted).toBeCloseTo(10.99, 2);
    expect(mean([1, 11])).toBe(6);
  });

  it("returns zero for no weight rather than dividing by zero", () => {
    expect(weightedMean([{ value: 5, weight: 0 }])).toBe(0);
    expect(weightedMean([])).toBe(0);
  });
});

describe("rollingAverage", () => {
  it("is null until there is enough history", () => {
    const result = rollingAverage([1, 2, 3, 4, 5], 3);
    expect(result.slice(0, 3)).toEqual([null, null, null]);
  });

  it("averages the preceding window, not including the current point", () => {
    const result = rollingAverage([1, 2, 3, 4, 5], 3);
    expect(result[3]).toBe(2); // mean of 1, 2, 3
    expect(result[4]).toBe(3); // mean of 2, 3, 4
  });
});

describe("conversionRate", () => {
  it("is a fraction", () => {
    expect(conversionRate(200, 10)).toBe(0.05);
  });

  it("is null when nothing entered the top", () => {
    expect(conversionRate(0, 0)).toBeNull();
  });
});
