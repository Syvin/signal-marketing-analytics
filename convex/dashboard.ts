import { v } from "convex/values";

import type { QueryCtx } from "./_generated/server";
import { query } from "./_generated/server";
import { assertSignedIn } from "./access";
import { compareChannels } from "./lib/attribution";
import {
  addDays,
  comparisonWindow,
  eachDay,
  today,
  type DateRange,
} from "./lib/dates";
import { sum, sumDefined, weightedMean } from "./lib/deltas";
import { buildFunnel, type FunnelPeriodInput } from "./lib/funnel";
import { isBookedStage } from "./lib/ghl";

/**
 * The overview — every source, one window, one shape.
 *
 * This is the only place in the app that reads all six tables at once, and it is
 * deliberately a single query rather than six. The reason is consistency of the
 * comparison window: if each card fetched its own period, a render that straddled
 * midnight would show four cards comparing against one window and two against
 * another, and the funnel would not add up. One query, one `end` date, one set of
 * arithmetic.
 *
 * Everything it returns is `number | null`, never a defaulted zero. A source that
 * has never synced is null; a source that synced and found nothing is 0. The UI
 * renders those differently on purpose — the first says "not connected", the
 * second says the week was quiet, and confusing the two is how a dashboard loses
 * the trust of the person reading it.
 */

const DEFAULT_DAYS = 28;

/** Sums a metric across a date range, returning null when no row carried it. */
function totalOf<T>(
  rows: readonly T[],
  pick: (row: T) => number | undefined,
): number | undefined {
  return sumDefined(rows.map(pick));
}

async function readWindow(
  ctx: QueryCtx,
  range: DateRange,
): Promise<FunnelPeriodInput> {
  const social = await ctx.db
    .query("socialDaily")
    .withIndex("by_date", (q) =>
      q.gte("date", range.start).lte("date", range.end),
    )
    .collect();

  const gbp = await ctx.db
    .query("gbpDaily")
    .withIndex("by_date", (q) =>
      q.gte("date", range.start).lte("date", range.end),
    )
    .collect();

  const site = await ctx.db
    .query("siteDaily")
    .withIndex("by_date", (q) =>
      q.gte("date", range.start).lte("date", range.end),
    )
    .collect();

  const search = await ctx.db
    .query("searchDaily")
    .withIndex("by_date", (q) =>
      q.gte("date", range.start).lte("date", range.end),
    )
    .collect();

  const leadRows = await ctx.db
    .query("leadsDaily")
    .withIndex("by_date", (q) =>
      q.gte("date", range.start).lte("date", range.end),
    )
    .collect();

  const won = await ctx.db
    .query("opportunities")
    .withIndex("by_status_date", (q) =>
      q.eq("status", "won").gte("date", range.start).lte("date", range.end),
    )
    .collect();

  const open = await ctx.db
    .query("opportunities")
    .withIndex("by_status_date", (q) =>
      q.eq("status", "open").gte("date", range.start).lte("date", range.end),
    )
    .collect();

  const gbpImpressions = sumDefined([
    totalOf(gbp, (row) => row.impressionsMapsDesktop),
    totalOf(gbp, (row) => row.impressionsMapsMobile),
    totalOf(gbp, (row) => row.impressionsSearchDesktop),
    totalOf(gbp, (row) => row.impressionsSearchMobile),
  ]);

  return {
    socialReach: totalOf(social, (row) => row.reach),
    gbpImpressions,
    gbpCallClicks: totalOf(gbp, (row) => row.callClicks),
    gbpWebsiteClicks: totalOf(gbp, (row) => row.websiteClicks),
    gbpDirectionRequests: totalOf(gbp, (row) => row.directionRequests),
    siteSessions: totalOf(site, (row) => row.sessions),
    searchClicks:
      search.length === 0 ? undefined : sum(search.map((row) => row.clicks)),
    leads: sum(leadRows.map((row) => row.count)),
    booked:
      open.filter((row) => isBookedStage(row.stageName)).length + won.length,
    won: won.length,
    wonValue: won.reduce((acc, row) => acc + row.monetaryValue, 0),
  };
}

const nullableNumber = v.union(v.number(), v.null());

const stageShape = v.object({
  key: v.union(
    v.literal("reach"),
    v.literal("interest"),
    v.literal("leads"),
    v.literal("booked"),
    v.literal("won"),
  ),
  label: v.string(),
  definition: v.string(),
  value: nullableNumber,
  previous: nullableNumber,
  overlapping: v.boolean(),
  components: v.array(
    v.object({
      label: v.string(),
      value: nullableNumber,
      definition: v.string(),
    }),
  ),
});

const linkShape = v.object({
  from: v.string(),
  to: v.string(),
  indicator: nullableNumber,
  crossSystem: v.boolean(),
});

const seriesPoint = v.object({
  date: v.string(),
  socialReach: nullableNumber,
  gbpImpressions: nullableNumber,
  sessions: nullableNumber,
  leads: v.number(),
});

export const overview = query({
  args: { days: v.optional(v.number()), endDate: v.optional(v.string()) },
  returns: v.object({
    range: v.object({ start: v.string(), end: v.string(), days: v.number() }),
    previousRange: v.object({ start: v.string(), end: v.string() }),
    stages: v.array(stageShape),
    links: v.array(linkShape),
    wonValue: v.number(),
    previousWonValue: v.number(),
    series: v.array(seriesPoint),
    channels: v.array(
      v.object({
        channel: v.string(),
        count: v.number(),
        previous: v.number(),
      }),
    ),
    search: v.object({
      clicks: nullableNumber,
      impressions: nullableNumber,
      ctr: nullableNumber,
      position: nullableNumber,
      previousClicks: nullableNumber,
      previousPosition: nullableNumber,
    }),
    reviews: v.object({
      count: v.number(),
      averageRating: nullableNumber,
      unreplied: v.number(),
    }),
  }),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);

    const days = Math.min(Math.max(args.days ?? DEFAULT_DAYS, 1), 365);
    // Ends yesterday by default: today is a partial day everywhere except the CRM,
    // and a partial day at the right edge of a chart always reads as a collapse.
    const end = args.endDate ?? addDays(today(Date.now()), -1);
    const windows = comparisonWindow(end, days);

    const [current, previous] = await Promise.all([
      readWindow(ctx, windows.current),
      readWindow(ctx, windows.previous),
    ]);

    const funnel = buildFunnel(current, previous);

    /* ------------------------------------------------------------- series */

    const social = await ctx.db
      .query("socialDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", windows.current.start).lte("date", windows.current.end),
      )
      .collect();
    const gbp = await ctx.db
      .query("gbpDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", windows.current.start).lte("date", windows.current.end),
      )
      .collect();
    const site = await ctx.db
      .query("siteDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", windows.current.start).lte("date", windows.current.end),
      )
      .collect();
    const leadRows = await ctx.db
      .query("leadsDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", windows.current.start).lte("date", windows.current.end),
      )
      .collect();

    const reachByDate = new Map<string, number | undefined>();
    for (const row of social) {
      if (row.reach === undefined) continue;
      reachByDate.set(row.date, (reachByDate.get(row.date) ?? 0) + row.reach);
    }

    const gbpByDate = new Map<string, number | undefined>();
    for (const row of gbp) {
      const total = sumDefined([
        row.impressionsMapsDesktop,
        row.impressionsMapsMobile,
        row.impressionsSearchDesktop,
        row.impressionsSearchMobile,
      ]);
      if (total !== undefined) gbpByDate.set(row.date, total);
    }

    const sessionsByDate = new Map<string, number | undefined>();
    for (const row of site) {
      if (row.sessions !== undefined)
        sessionsByDate.set(row.date, row.sessions);
    }

    const leadsByDate = new Map<string, number>();
    for (const row of leadRows) {
      leadsByDate.set(row.date, (leadsByDate.get(row.date) ?? 0) + row.count);
    }

    // Every day in the window appears, so a gap in a source draws as a gap rather
    // than as a straight line between the days either side of it.
    const series = eachDay(windows.current).map((date) => ({
      date,
      socialReach: reachByDate.get(date) ?? null,
      gbpImpressions: gbpByDate.get(date) ?? null,
      sessions: sessionsByDate.get(date) ?? null,
      leads: leadsByDate.get(date) ?? 0,
    }));

    /* ----------------------------------------------------------- channels */

    const previousLeadRows = await ctx.db
      .query("leadsDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", windows.previous.start).lte("date", windows.previous.end),
      )
      .collect();

    const channelTotals = new Map<
      string,
      { count: number; previous: number }
    >();
    for (const row of leadRows) {
      const entry = channelTotals.get(row.channel) ?? { count: 0, previous: 0 };
      entry.count += row.count;
      channelTotals.set(row.channel, entry);
    }
    for (const row of previousLeadRows) {
      const entry = channelTotals.get(row.channel) ?? { count: 0, previous: 0 };
      entry.previous += row.count;
      channelTotals.set(row.channel, entry);
    }

    const channels = [...channelTotals.entries()]
      .map(([channel, value]) => ({ channel, ...value }))
      .sort(
        (a, b) => b.count - a.count || compareChannels(a.channel, b.channel),
      );

    /* ------------------------------------------------------------- search */

    const searchRows = await ctx.db
      .query("searchDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", windows.current.start).lte("date", windows.current.end),
      )
      .collect();
    const previousSearch = await ctx.db
      .query("searchDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", windows.previous.start).lte("date", windows.previous.end),
      )
      .collect();

    const searchImpressions = sum(searchRows.map((row) => row.impressions));
    const searchClicks = sum(searchRows.map((row) => row.clicks));

    /* ------------------------------------------------------------ reviews */

    const reviews = await ctx.db
      .query("gbpReviews")
      .withIndex("by_created")
      .collect();
    const ratingTotal = reviews.reduce((acc, review) => acc + review.rating, 0);

    return {
      range: { ...windows.current, days },
      previousRange: windows.previous,
      stages: funnel.stages.map((stage) => ({
        key: stage.key,
        label: stage.label,
        definition: stage.definition,
        value: stage.value ?? null,
        previous: stage.previous ?? null,
        overlapping: stage.overlapping,
        components: stage.components.map((component) => ({
          label: component.label,
          value: component.value ?? null,
          definition: component.definition,
        })),
      })),
      links: funnel.links.map((link) => ({
        from: link.from,
        to: link.to,
        indicator: link.indicator,
        crossSystem: link.crossSystem,
      })),
      wonValue: funnel.wonValue,
      previousWonValue: funnel.previousWonValue,
      series,
      channels,
      search: {
        clicks: searchRows.length === 0 ? null : searchClicks,
        impressions: searchRows.length === 0 ? null : searchImpressions,
        // CTR and position are impression-weighted, not the mean of the daily
        // averages: a quiet day with one impression and rank 1 would otherwise
        // pull the month's average position up as hard as the busiest day.
        ctr: searchImpressions === 0 ? null : searchClicks / searchImpressions,
        position:
          searchRows.length === 0
            ? null
            : weightedMean(
                searchRows.map((row) => ({
                  value: row.position,
                  weight: row.impressions,
                })),
              ),
        previousClicks:
          previousSearch.length === 0
            ? null
            : sum(previousSearch.map((row) => row.clicks)),
        previousPosition:
          previousSearch.length === 0
            ? null
            : weightedMean(
                previousSearch.map((row) => ({
                  value: row.position,
                  weight: row.impressions,
                })),
              ),
      },
      reviews: {
        count: reviews.length,
        averageRating:
          reviews.length === 0
            ? null
            : Math.round((ratingTotal / reviews.length) * 100) / 100,
        unreplied: reviews.filter((review) => !review.replied).length,
      },
    };
  },
});

/**
 * Whether there is anything to show at all.
 *
 * Called before the overview so a deployment whose credentials are not set yet
 * lands on a guided setup screen instead of a grid of dashes. A dashboard's first
 * run is the moment it is most likely to be abandoned, and "nothing has synced
 * yet, here is what to do" is the difference.
 */
export const status = query({
  args: {},
  returns: v.object({
    hasAnyData: v.boolean(),
    connected: v.array(v.string()),
    missing: v.array(v.string()),
    lastSyncAt: nullableNumber,
  }),
  handler: async (ctx) => {
    await assertSignedIn(ctx);

    const sources = [
      "facebook",
      "instagram",
      "gbp",
      "ga4",
      "gsc",
      "ghl",
    ] as const;
    const connected: string[] = [];
    const missing: string[] = [];
    let lastSyncAt: number | null = null;

    for (const source of sources) {
      const latest = await ctx.db
        .query("syncRuns")
        .withIndex("by_source_started", (q) => q.eq("source", source))
        .order("desc")
        .first();

      if (latest === null || latest.status === "skipped") {
        missing.push(source);
        continue;
      }
      connected.push(source);
      if (lastSyncAt === null || latest.startedAt > lastSyncAt) {
        lastSyncAt = latest.startedAt;
      }
    }

    const anyRow = await ctx.db
      .query("leadsDaily")
      .withIndex("by_date")
      .first();
    const anySocial = await ctx.db
      .query("socialDaily")
      .withIndex("by_date")
      .first();

    return {
      hasAnyData: anyRow !== null || anySocial !== null,
      connected,
      missing,
      lastSyncAt,
    };
  },
});
