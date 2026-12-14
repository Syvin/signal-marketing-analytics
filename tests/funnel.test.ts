import { describe, expect, it } from "vitest";

import { buildFunnel, type FunnelPeriodInput } from "@convex/lib/funnel";

const base: FunnelPeriodInput = {
  socialReach: 12_693,
  gbpImpressions: 4_100,
  gbpCallClicks: 62,
  gbpWebsiteClicks: 88,
  gbpDirectionRequests: 21,
  siteSessions: 540,
  searchClicks: 130,
  leads: 46,
  booked: 18,
  won: 7,
  wonValue: 31_400,
};

const previous: FunnelPeriodInput = {
  ...base,
  socialReach: 11_633,
  gbpImpressions: 3_900,
  siteSessions: 500,
  leads: 40,
  booked: 15,
  won: 5,
  wonValue: 22_000,
};

describe("buildFunnel", () => {
  it("sums reach across the two systems that measure it", () => {
    const funnel = buildFunnel(base, previous);
    const reach = funnel.stages.find((stage) => stage.key === "reach");
    expect(reach?.value).toBe(12_693 + 4_100);
  });

  it("marks reach as overlapping, because the same person can be in both", () => {
    const funnel = buildFunnel(base, previous);
    expect(funnel.stages.find((stage) => stage.key === "reach")?.overlapping).toBe(true);
  });

  it("does NOT add profile actions to sessions", () => {
    // A Google Business Profile website click becomes a GA4 session. Adding them
    // would count that visitor twice, which is the single easiest way to make a
    // cross-platform funnel lie.
    const funnel = buildFunnel(base, previous);
    const interest = funnel.stages.find((stage) => stage.key === "interest");
    expect(interest?.value).toBe(540);
    expect(interest?.overlapping).toBe(false);
  });

  it("still exposes the profile actions as components of Interest", () => {
    const funnel = buildFunnel(base, previous);
    const interest = funnel.stages.find((stage) => stage.key === "interest");
    const labels = interest?.components.map((component) => component.label) ?? [];
    expect(labels).toContain("Profile calls");
    expect(labels).toContain("Profile site clicks");
  });

  it("marks the CRM boundaries as same-system and the rest as cross-system", () => {
    const funnel = buildFunnel(base, previous);
    const byPair = Object.fromEntries(
      funnel.links.map((link) => [`${link.from}->${link.to}`, link.crossSystem]),
    );
    expect(byPair["reach->interest"]).toBe(true);
    expect(byPair["interest->leads"]).toBe(true);
    // These two count the same entities in the same system, so they are real
    // conversion rates and the UI is allowed to call them that.
    expect(byPair["leads->booked"]).toBe(false);
    expect(byPair["booked->won"]).toBe(false);
  });

  it("computes the CRM conversion rates correctly", () => {
    const funnel = buildFunnel(base, previous);
    const leadsToBooked = funnel.links.find(
      (link) => link.from === "leads" && link.to === "booked",
    );
    expect(leadsToBooked?.indicator).toBeCloseTo(18 / 46, 6);
  });

  it("leaves a stage undefined when its sources never reported", () => {
    const unmeasured: FunnelPeriodInput = {
      ...base,
      socialReach: undefined,
      gbpImpressions: undefined,
    };
    const funnel = buildFunnel(unmeasured, previous);
    const reach = funnel.stages.find((stage) => stage.key === "reach");
    // Not 0 — nobody measured it, which is a different claim from "nobody saw it".
    expect(reach?.value).toBeUndefined();
  });

  it("nulls the indicator rather than dividing by an unmeasured stage", () => {
    const unmeasured: FunnelPeriodInput = {
      ...base,
      socialReach: undefined,
      gbpImpressions: undefined,
    };
    const funnel = buildFunnel(unmeasured, previous);
    const link = funnel.links.find((l) => l.from === "reach" && l.to === "interest");
    expect(link?.indicator).toBeNull();
  });

  it("survives a period with no leads at all", () => {
    const empty: FunnelPeriodInput = {
      ...base,
      leads: 0,
      booked: 0,
      won: 0,
      wonValue: 0,
    };
    const funnel = buildFunnel(empty, previous);
    const leadsToBooked = funnel.links.find(
      (link) => link.from === "leads" && link.to === "booked",
    );
    expect(leadsToBooked?.indicator).toBeNull();
    expect(funnel.wonValue).toBe(0);
  });

  it("carries won value on both sides so revenue can be compared", () => {
    const funnel = buildFunnel(base, previous);
    expect(funnel.wonValue).toBe(31_400);
    expect(funnel.previousWonValue).toBe(22_000);
  });

  it("returns the five stages in funnel order", () => {
    const funnel = buildFunnel(base, previous);
    expect(funnel.stages.map((stage) => stage.key)).toEqual([
      "reach",
      "interest",
      "leads",
      "booked",
      "won",
    ]);
  });

  it("gives every stage a definition, so nothing is unexplained in the UI", () => {
    const funnel = buildFunnel(base, previous);
    for (const stage of funnel.stages) {
      expect(stage.definition.length).toBeGreaterThan(20);
    }
  });
});
