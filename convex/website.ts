import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalAction, internalMutation, query } from "./_generated/server";
import { assertSignedIn } from "./access";
import { searchWindow, syncWindow } from "./lib/dates";
import {
  ga4PropertyId,
  googleOAuth,
  gscSiteUrl,
  isConfigured,
  syncWindowDays,
} from "./lib/env";
import {
  fetchChannelDaily,
  fetchLandingPages,
  fetchSiteDaily,
} from "./lib/ga4";
import { getGoogleToken } from "./lib/googleAuth";
import { fetchSearchDaily, fetchSearchTerms } from "./lib/gsc";
import { defined } from "./lib/optional";

/**
 * The website leg: GA4 for what happened on the site, Search Console for how
 * people got there from Google.
 *
 * They are two `syncRuns` rows because they are two different ceilings. GA4 needs
 * a property the credential has been granted on; Search Console needs the domain
 * to be a *verified* property on the same account. Either can be missing while
 * the other works perfectly, and conflating them would mean a missing Search
 * Console verification reads as "the website is broken".
 *
 * The two also disagree about time on purpose: GA4 is synced through yesterday,
 * Search Console through three days ago, because that is when its numbers stop
 * moving. Comparing a finalised window against a still-filling one manufactures a
 * decline that is not there.
 */

const siteRow = v.object({
  date: v.string(),
  sessions: v.optional(v.number()),
  totalUsers: v.optional(v.number()),
  newUsers: v.optional(v.number()),
  engagedSessions: v.optional(v.number()),
  averageSessionDuration: v.optional(v.number()),
  keyEvents: v.optional(v.number()),
});

const searchRow = v.object({
  date: v.string(),
  clicks: v.number(),
  impressions: v.number(),
  ctr: v.number(),
  position: v.number(),
});

/* -------------------------------------------------------------------- write */

export const upsertSiteDaily = internalMutation({
  args: {
    rows: v.array(siteRow),
    channels: v.array(
      v.object({
        date: v.string(),
        channel: v.string(),
        sessions: v.number(),
        totalUsers: v.number(),
        keyEvents: v.optional(v.number()),
      }),
    ),
    pages: v.array(
      v.object({
        windowStart: v.string(),
        windowEnd: v.string(),
        path: v.string(),
        sessions: v.number(),
        totalUsers: v.number(),
        keyEvents: v.optional(v.number()),
      }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, args) => {
    const now = Date.now();

    for (const row of args.rows) {
      const existing = await ctx.db
        .query("siteDaily")
        .withIndex("by_date", (q) => q.eq("date", row.date))
        .unique();
      if (existing === null) {
        await ctx.db.insert("siteDaily", { ...row, fetchedAt: now });
      } else {
        await ctx.db.patch(existing._id, { ...row, fetchedAt: now });
      }
    }

    // Channel rows are replaced per day rather than patched: GA4 can drop a
    // channel entirely on a re-sync (late attribution moves sessions between
    // groups), and a patch-only strategy would leave the vanished channel behind
    // as a ghost row that never updates again.
    const dates = new Set(args.channels.map((row) => row.date));
    for (const date of dates) {
      const stale = await ctx.db
        .query("siteChannelDaily")
        .withIndex("by_date", (q) => q.eq("date", date))
        .collect();
      for (const row of stale) await ctx.db.delete(row._id);
    }
    for (const row of args.channels) {
      await ctx.db.insert("siteChannelDaily", { ...row, fetchedAt: now });
    }

    if (args.pages.length > 0) {
      const first = args.pages[0];
      if (first !== undefined) {
        const stale = await ctx.db
          .query("sitePages")
          .withIndex("by_window", (q) =>
            q
              .eq("windowStart", first.windowStart)
              .eq("windowEnd", first.windowEnd),
          )
          .collect();
        for (const row of stale) await ctx.db.delete(row._id);
      }
      for (const page of args.pages) {
        await ctx.db.insert("sitePages", { ...page, fetchedAt: now });
      }
    }

    return args.rows.length;
  },
});

export const upsertSearch = internalMutation({
  args: {
    rows: v.array(searchRow),
    terms: v.array(
      v.object({
        windowStart: v.string(),
        windowEnd: v.string(),
        dimension: v.union(v.literal("query"), v.literal("page")),
        value: v.string(),
        clicks: v.number(),
        impressions: v.number(),
        ctr: v.number(),
        position: v.number(),
      }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, args) => {
    const now = Date.now();

    for (const row of args.rows) {
      const existing = await ctx.db
        .query("searchDaily")
        .withIndex("by_date", (q) => q.eq("date", row.date))
        .unique();
      if (existing === null) {
        await ctx.db.insert("searchDaily", { ...row, fetchedAt: now });
      } else {
        await ctx.db.patch(existing._id, { ...row, fetchedAt: now });
      }
    }

    for (const dimension of ["query", "page"] as const) {
      const incoming = args.terms.filter(
        (term) => term.dimension === dimension,
      );
      const first = incoming[0];
      if (first === undefined) continue;
      const stale = await ctx.db
        .query("searchTerms")
        .withIndex("by_window_dimension", (q) =>
          q
            .eq("windowStart", first.windowStart)
            .eq("windowEnd", first.windowEnd)
            .eq("dimension", dimension),
        )
        .collect();
      for (const row of stale) await ctx.db.delete(row._id);
      for (const term of incoming) {
        await ctx.db.insert("searchTerms", { ...term, fetchedAt: now });
      }
    }

    return args.rows.length;
  },
});

/* --------------------------------------------------------------------- sync */

/** Top pages and queries are refreshed over this trailing window on every run. */
const TERM_WINDOW_DAYS = 28;

export const sync = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!isConfigured(googleOAuth)) {
      for (const leg of ["ga4", "gsc"] as const) {
        await ctx.runMutation(internal.syncRuns.recordSkipped, {
          source: leg,
          reason: "Google OAuth is not configured.",
        });
      }
      return null;
    }

    const days = args.days ?? syncWindowDays();
    const now = Date.now();
    const token = await getGoogleToken();

    /* ------------------------------------------------------------------ GA4 */
    if (isConfigured(ga4PropertyId)) {
      const range = syncWindow(now, days);
      const termRange = syncWindow(now, TERM_WINDOW_DAYS);
      const runId = await ctx.runMutation(internal.syncRuns.start, {
        source: "ga4",
        daysRequested: days,
      });
      try {
        const propertyId = ga4PropertyId();
        const [rows, channels, pages] = await Promise.all([
          fetchSiteDaily(token, propertyId, range),
          fetchChannelDaily(token, propertyId, range),
          fetchLandingPages(token, propertyId, termRange),
        ]);

        const written = await ctx.runMutation(
          internal.website.upsertSiteDaily,
          {
            rows,
            channels,
            pages: pages.map((page) => ({
              windowStart: termRange.start,
              windowEnd: termRange.end,
              ...page,
            })),
          },
        );

        await ctx.runMutation(internal.syncRuns.finish, {
          runId,
          status: "ok",
          rowsWritten: written,
        });
        await ctx.runMutation(internal.alerts.resolve, {
          dedupeKey: "sync:ga4",
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await ctx.runMutation(internal.syncRuns.finish, {
          runId,
          status: "error",
          error: message,
        });
        await ctx.runMutation(internal.alerts.raise, {
          kind: "sync_error",
          severity: "critical",
          source: "ga4",
          title: "Website analytics sync failed",
          body: message.slice(0, 600),
          dedupeKey: "sync:ga4",
        });
      }
    } else {
      await ctx.runMutation(internal.syncRuns.recordSkipped, {
        source: "ga4",
        reason: "GA4_PROPERTY_ID is not set.",
      });
      await ctx.runMutation(internal.alerts.raise, {
        kind: "credential_missing",
        severity: "warning",
        source: "ga4",
        title: "GA4 property not set",
        body: "Site traffic is missing because GA4_PROPERTY_ID has not been set. It is the numeric id in GA4 → Admin → Property details.",
        dedupeKey: "credential:ga4",
      });
    }

    /* -------------------------------------------------------- Search Console */
    {
      // Shifted back three days: this is the lag, and it is the whole reason
      // Search Console gets its own window rather than reusing GA4's.
      const range = searchWindow(now, days);
      const termRange = searchWindow(now, TERM_WINDOW_DAYS);
      const runId = await ctx.runMutation(internal.syncRuns.start, {
        source: "gsc",
        daysRequested: days,
      });
      try {
        const site = gscSiteUrl();
        const [daily, queries, pages] = await Promise.all([
          fetchSearchDaily(token, site, range),
          fetchSearchTerms(token, site, termRange, "query"),
          fetchSearchTerms(token, site, termRange, "page"),
        ]);

        const written = await ctx.runMutation(internal.website.upsertSearch, {
          rows: daily.map((row) => ({
            date: row.key,
            clicks: row.clicks,
            impressions: row.impressions,
            ctr: row.ctr,
            position: row.position,
          })),
          terms: [
            ...queries.map((row) => ({
              windowStart: termRange.start,
              windowEnd: termRange.end,
              dimension: "query" as const,
              value: row.key,
              clicks: row.clicks,
              impressions: row.impressions,
              ctr: row.ctr,
              position: row.position,
            })),
            ...pages.map((row) => ({
              windowStart: termRange.start,
              windowEnd: termRange.end,
              dimension: "page" as const,
              value: row.key,
              clicks: row.clicks,
              impressions: row.impressions,
              ctr: row.ctr,
              position: row.position,
            })),
          ],
        });

        await ctx.runMutation(internal.syncRuns.finish, {
          runId,
          status: "ok",
          rowsWritten: written,
        });
        await ctx.runMutation(internal.alerts.resolve, {
          dedupeKey: "sync:gsc",
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await ctx.runMutation(internal.syncRuns.finish, {
          runId,
          status: "error",
          error: message,
        });
        await ctx.runMutation(internal.alerts.raise, {
          kind: "sync_error",
          severity: "warning",
          source: "gsc",
          title: "Search Console sync failed",
          body: `${message.slice(0, 500)}\n\nThe usual cause is that ${gscSiteUrl()} is not a verified property on the Google account behind GOOGLE_REFRESH_TOKEN, or that it is verified as a URL-prefix property under a different spelling.`,
          dedupeKey: "sync:gsc",
        });
      }
    }

    return null;
  },
});

/* --------------------------------------------------------------------- read */

export const siteDaily = query({
  args: { start: v.string(), end: v.string() },
  returns: v.array(siteRow),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("siteDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", args.start).lte("date", args.end),
      )
      .collect();
    return rows.map((row) => ({
      date: row.date,
      ...defined("sessions", row.sessions),
      ...defined("totalUsers", row.totalUsers),
      ...defined("newUsers", row.newUsers),
      ...defined("engagedSessions", row.engagedSessions),
      ...defined("averageSessionDuration", row.averageSessionDuration),
      ...defined("keyEvents", row.keyEvents),
    }));
  },
});

export const channels = query({
  args: { start: v.string(), end: v.string() },
  returns: v.array(
    v.object({
      channel: v.string(),
      sessions: v.number(),
      totalUsers: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("siteChannelDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", args.start).lte("date", args.end),
      )
      .collect();

    const totals = new Map<string, { sessions: number; totalUsers: number }>();
    for (const row of rows) {
      const entry = totals.get(row.channel) ?? { sessions: 0, totalUsers: 0 };
      entry.sessions += row.sessions;
      entry.totalUsers += row.totalUsers;
      totals.set(row.channel, entry);
    }
    return [...totals.entries()]
      .map(([channel, value]) => ({ channel, ...value }))
      .sort((a, b) => b.sessions - a.sessions);
  },
});

export const searchDaily = query({
  args: { start: v.string(), end: v.string() },
  returns: v.array(searchRow),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("searchDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", args.start).lte("date", args.end),
      )
      .collect();
    return rows.map((row) => ({
      date: row.date,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
    }));
  },
});

export const searchTerms = query({
  args: {
    dimension: v.union(v.literal("query"), v.literal("page")),
    limit: v.optional(v.number()),
  },
  returns: v.array(
    v.object({
      value: v.string(),
      clicks: v.number(),
      impressions: v.number(),
      ctr: v.number(),
      position: v.number(),
      windowStart: v.string(),
      windowEnd: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("searchTerms")
      .withIndex("by_dimension_value", (q) => q.eq("dimension", args.dimension))
      .collect();

    // Only the most recent window: older snapshots are kept for history but
    // showing two windows at once would double-count every term.
    const newest = rows.reduce<string>(
      (acc, row) => (row.windowEnd > acc ? row.windowEnd : acc),
      "",
    );
    return rows
      .filter((row) => row.windowEnd === newest)
      .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
      .slice(0, Math.min(args.limit ?? 25, 100))
      .map((row) => ({
        value: row.value,
        clicks: row.clicks,
        impressions: row.impressions,
        ctr: row.ctr,
        position: row.position,
        windowStart: row.windowStart,
        windowEnd: row.windowEnd,
      }));
  },
});

export const landingPages = query({
  args: { limit: v.optional(v.number()) },
  returns: v.array(
    v.object({
      path: v.string(),
      sessions: v.number(),
      totalUsers: v.number(),
      keyEvents: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db.query("sitePages").collect();
    const newest = rows.reduce<string>(
      (acc, row) => (row.windowEnd > acc ? row.windowEnd : acc),
      "",
    );
    return rows
      .filter((row) => row.windowEnd === newest)
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, Math.min(args.limit ?? 25, 100))
      .map((row) => ({
        path: row.path,
        sessions: row.sessions,
        totalUsers: row.totalUsers,
        ...defined("keyEvents", row.keyEvents),
      }));
  },
});
