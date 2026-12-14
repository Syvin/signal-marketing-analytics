/**
 * Assembling five measurement systems into one funnel — and being honest about
 * what that does and does not mean.
 *
 * The temptation with a cross-platform funnel is to draw a tapering shape and
 * imply that the people in each band are a subset of the band above. They are
 * not. Facebook reach counts a person who scrolled past; Google Business Profile
 * impressions count a search result; GA4 counts a browser session; the CRM counts
 * a phone number. The same customer can be in all four, in three, or appear only
 * at the bottom because they saw a van in the street.
 *
 * So this module does three things and refuses a fourth:
 *
 *  1. It reports each stage's headline number and the components it came from.
 *  2. It marks a stage `overlapping` when its components come from systems that
 *     can count the same human twice, so the UI can say so rather than implying
 *     a clean total.
 *  3. It computes stage-to-stage ratios as **indicators** — the type calls them
 *     `indicator`, not `conversionRate`, and `crossSystem` is true for every
 *     boundary where the two sides are measured by different systems.
 *
 *  4. It does not deduplicate people across platforms, because nothing in the
 *     available data can. Any number that claimed to would be invented.
 *
 * The one boundary where the ratio IS a true conversion is leads → booked → won:
 * all three come from the same CRM and count the same entities.
 */

import { conversionRate, sumDefined } from "./deltas";

export type StageKey = "reach" | "interest" | "leads" | "booked" | "won";

export type StageComponent = {
  readonly label: string;
  readonly value: number | undefined;
  readonly definition: string;
};

export type FunnelStage = {
  readonly key: StageKey;
  readonly label: string;
  readonly definition: string;
  readonly value: number | undefined;
  readonly previous: number | undefined;
  readonly components: readonly StageComponent[];
  /** Components come from systems that can count the same person more than once. */
  readonly overlapping: boolean;
};

export type StageLink = {
  readonly from: StageKey;
  readonly to: StageKey;
  /** Fraction, or `null` when the upper stage is zero or unmeasured. */
  readonly indicator: number | null;
  /**
   * `true` when the two stages are measured by different systems, so the ratio
   * tracks direction over time but is not a conversion rate.
   */
  readonly crossSystem: boolean;
};

export type FunnelPeriodInput = {
  readonly socialReach: number | undefined;
  readonly gbpImpressions: number | undefined;
  readonly gbpCallClicks: number | undefined;
  readonly gbpWebsiteClicks: number | undefined;
  readonly gbpDirectionRequests: number | undefined;
  readonly siteSessions: number | undefined;
  readonly searchClicks: number | undefined;
  readonly leads: number;
  readonly booked: number;
  readonly won: number;
  readonly wonValue: number;
};

export type Funnel = {
  readonly stages: readonly FunnelStage[];
  readonly links: readonly StageLink[];
  readonly wonValue: number;
  readonly previousWonValue: number;
};

function stageValues(
  input: FunnelPeriodInput,
): Record<StageKey, number | undefined> {
  return {
    reach: sumDefined([input.socialReach, input.gbpImpressions]),
    // Deliberately NOT adding site sessions to GBP actions: a GBP website click
    // becomes a GA4 session, so summing them counts that visitor twice. Sessions
    // is the broader measure and the actions are shown as its components.
    interest: sumDefined([input.siteSessions]),
    leads: input.leads,
    booked: input.booked,
    won: input.won,
  };
}

export function buildFunnel(
  current: FunnelPeriodInput,
  previous: FunnelPeriodInput,
): Funnel {
  const now = stageValues(current);
  const before = stageValues(previous);

  const stages: FunnelStage[] = [
    {
      key: "reach",
      label: "Reach",
      definition:
        "People who saw the business on social, plus times the business appeared in Google Search or Maps. Two systems that cannot see each other, so the same person may be counted twice.",
      value: now.reach,
      previous: before.reach,
      overlapping: true,
      components: [
        {
          label: "Social reach",
          value: current.socialReach,
          definition: "Unique accounts that saw a Facebook or Instagram post.",
        },
        {
          label: "Profile impressions",
          value: current.gbpImpressions,
          definition:
            "Times the Google Business Profile was shown in Search or Maps, across desktop and mobile.",
        },
      ],
    },
    {
      key: "interest",
      label: "Interest",
      definition:
        "Visits to the website. The profile actions beside it are the ways someone can act without ever loading the site.",
      value: now.interest,
      previous: before.interest,
      overlapping: false,
      components: [
        {
          label: "Sessions",
          value: current.siteSessions,
          definition: "GA4 sessions on example-painting.com.",
        },
        {
          label: "Search clicks",
          value: current.searchClicks,
          definition: "Clicks from Google search results, per Search Console.",
        },
        {
          label: "Profile calls",
          value: current.gbpCallClicks,
          definition: "Taps on the call button in the Google Business Profile.",
        },
        {
          label: "Profile site clicks",
          value: current.gbpWebsiteClicks,
          definition:
            "Clicks through to the website from the Google Business Profile.",
        },
        {
          label: "Direction requests",
          value: current.gbpDirectionRequests,
          definition: "Requests for directions to the business address.",
        },
      ],
    },
    {
      key: "leads",
      label: "Leads",
      definition: "Contacts created in the CRM — someone asked for a price.",
      value: now.leads,
      previous: before.leads,
      overlapping: false,
      components: [],
    },
    {
      key: "booked",
      label: "Booked",
      definition: "Opportunities that reached an estimate or a booked call.",
      value: now.booked,
      previous: before.booked,
      overlapping: false,
      components: [],
    },
    {
      key: "won",
      label: "Won",
      definition: "Opportunities marked won in the CRM.",
      value: now.won,
      previous: before.won,
      overlapping: false,
      components: [],
    },
  ];

  const boundaries: readonly {
    from: StageKey;
    to: StageKey;
    crossSystem: boolean;
  }[] = [
    { from: "reach", to: "interest", crossSystem: true },
    { from: "interest", to: "leads", crossSystem: true },
    // Same system, same entities — these two are real conversion rates.
    { from: "leads", to: "booked", crossSystem: false },
    { from: "booked", to: "won", crossSystem: false },
  ];

  const links: StageLink[] = boundaries.map((link) => {
    const top = now[link.from];
    const bottom = now[link.to];
    return {
      ...link,
      indicator:
        top === undefined || bottom === undefined
          ? null
          : conversionRate(top, bottom),
    };
  });

  return {
    stages,
    links,
    wonValue: current.wonValue,
    previousWonValue: previous.wonValue,
  };
}

/**
 * Cost per lead is deliberately absent from this file.
 *
 * Ad spend is not among the sources this app reads, so any cost figure would have
 * to be typed in by hand and would silently go stale. A blank "CPL: —" tile that
 * never fills in is worse than no tile: it reads as a broken integration. Add the
 * Meta Ads Insights leg first, then the number can be computed rather than
 * claimed.
 */
export const ABSENT_BY_DESIGN = [
  "cost per lead",
  "return on ad spend",
] as const;
