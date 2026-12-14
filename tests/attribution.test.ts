import { describe, expect, it } from "vitest";

import { compareChannels, resolveChannel } from "@convex/lib/attribution";

/**
 * The source strings below are the real ones observed in the business's GoHighLevel
 * sub-account, not invented examples. That is the point of this file: the
 * mapping is only worth anything if it is tested against what the CRM actually
 * writes.
 */

const blank = {
  source: null,
  medium: null,
  utmSource: null,
  sessionSource: null,
} as const;

describe("resolveChannel", () => {
  it("maps the Facebook lead form the business actually uses", () => {
    expect(resolveChannel({ ...blank, source: "FMM Facebook Lead Form" })).toBe("Facebook");
  });

  it("prefers Instagram over Facebook when both words appear", () => {
    // Instagram lead forms are delivered through Meta plumbing, so "instagram"
    // and "facebook" routinely appear in the same string. Order of the rules is
    // what makes this deterministic.
    expect(
      resolveChannel({ ...blank, source: "Instagram Lead Form (via Facebook)" }),
    ).toBe("Instagram");
  });

  it("maps Google Business Profile in its several spellings", () => {
    for (const source of [
      "Google My Business",
      "GMB call",
      "google business profile",
      "Google Maps listing",
    ]) {
      expect(resolveChannel({ ...blank, source })).toBe("Google Business Profile");
    }
  });

  it("maps a website form", () => {
    expect(resolveChannel({ ...blank, source: "Contact Us Form" })).toBe("Website form");
    expect(resolveChannel({ ...blank, source: "website quote request" })).toBe(
      "Website form",
    );
  });

  it("maps an inbound call", () => {
    expect(resolveChannel({ ...blank, source: "Missed Call Text Back" })).toBe("Phone call");
  });

  it("maps the lead marketplaces separately from real referrals", () => {
    expect(resolveChannel({ ...blank, source: "Angi Leads" })).toBe("Lead marketplace");
    expect(resolveChannel({ ...blank, source: "Thumbtack" })).toBe("Lead marketplace");
    expect(resolveChannel({ ...blank, source: "referral from neighbor" })).toBe("Referral");
  });

  it("ignores zapier as a medium, because it describes plumbing not a channel", () => {
    // This is the exact shape the business's Facebook leads arrive in. Reading `medium`
    // here would produce a "Zapier" bar that no marketing decision can act on.
    expect(
      resolveChannel({
        source: null,
        medium: "zapier",
        utmSource: null,
        sessionSource: "Third Party",
      }),
    ).toBe("Unattributed");
  });

  it("ignores a bare 'other' medium for the same reason", () => {
    expect(
      resolveChannel({
        source: null,
        medium: "other",
        utmSource: null,
        sessionSource: "Other",
      }),
    ).toBe("Unattributed");
  });

  it("keeps an unrecognised source as itself rather than bucketing it", () => {
    // Rule 2. A new integration must be visible as itself so somebody notices it
    // and adds a rule — not swallowed into an "Other" bucket that quietly grows.
    expect(resolveChannel({ ...blank, source: "Billboard on Route 4" })).toBe(
      "Billboard on Route 4",
    );
  });

  it("falls back to Unattributed only when there is genuinely nothing", () => {
    expect(resolveChannel(blank)).toBe("Unattributed");
  });

  it("reads utmSource when there is no source string", () => {
    expect(resolveChannel({ ...blank, utmSource: "facebook" })).toBe("Facebook");
  });

  it("normalises whitespace and case", () => {
    expect(resolveChannel({ ...blank, source: "  FACEBOOK   Lead  Form " })).toBe("Facebook");
  });
});

describe("compareChannels", () => {
  it("puts known channels in their declared order", () => {
    const sorted = ["Phone call", "Facebook", "Website form"].sort(compareChannels);
    expect(sorted).toEqual(["Facebook", "Website form", "Phone call"]);
  });

  it("sorts unknown channels after known ones, alphabetically", () => {
    const sorted = ["Zebra Ads", "Billboard", "Facebook"].sort(compareChannels);
    expect(sorted).toEqual(["Facebook", "Billboard", "Zebra Ads"]);
  });
});
