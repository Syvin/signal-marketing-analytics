import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalAction, internalMutation, query } from "./_generated/server";
import { assertSignedIn } from "./access";
import { syncWindow } from "./lib/dates";
import {
  gbpTarget,
  googleOAuth,
  isConfigured,
  syncWindowDays,
} from "./lib/env";
import { fetchDailyMetrics, fetchReviews } from "./lib/gbp";
import { getGoogleToken } from "./lib/googleAuth";
import { defined, stripInternals } from "./lib/optional";

/**
 * Google Business Profile — impressions, the actions people take on the listing,
 * and reviews.
 *
 * For a local contractor this is very likely the highest-intent source in the
 * whole app: somebody searching "painters near me" and tapping the call button is
 * a different creature from somebody who scrolled past a photo on Instagram. The
 * dashboard treats it that way, and `callClicks` sits in the Interest band of the
 * funnel rather than with the impressions above it.
 *
 * The reviews leg runs inside the same action but inside its own try/catch. It
 * reads a Google API generation that is on the deprecation track, and losing
 * reviews must not cost the daily metrics that came back fine two lines earlier.
 */

const gbpRow = v.object({
  date: v.string(),
  impressionsMapsDesktop: v.optional(v.number()),
  impressionsMapsMobile: v.optional(v.number()),
  impressionsSearchDesktop: v.optional(v.number()),
  impressionsSearchMobile: v.optional(v.number()),
  callClicks: v.optional(v.number()),
  websiteClicks: v.optional(v.number()),
  directionRequests: v.optional(v.number()),
  conversations: v.optional(v.number()),
  bookings: v.optional(v.number()),
});

export const upsertDaily = internalMutation({
  args: { rows: v.array(gbpRow) },
  returns: v.number(),
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const row of args.rows) {
      const existing = await ctx.db
        .query("gbpDaily")
        .withIndex("by_date", (q) => q.eq("date", row.date))
        .unique();
      if (existing === null) {
        await ctx.db.insert("gbpDaily", { ...row, fetchedAt: now });
      } else {
        await ctx.db.patch(existing._id, { ...row, fetchedAt: now });
      }
    }
    return args.rows.length;
  },
});

export const upsertReviews = internalMutation({
  args: {
    reviews: v.array(
      v.object({
        reviewId: v.string(),
        rating: v.number(),
        comment: v.optional(v.string()),
        authorName: v.optional(v.string()),
        authorPhotoUrl: v.optional(v.string()),
        createdAt: v.number(),
        updatedAt: v.optional(v.number()),
        replied: v.boolean(),
        repliedAt: v.optional(v.number()),
      }),
    ),
  },
  returns: v.object({ written: v.number(), newReviews: v.number() }),
  handler: async (ctx, args) => {
    const now = Date.now();
    let newReviews = 0;

    for (const review of args.reviews) {
      const existing = await ctx.db
        .query("gbpReviews")
        .withIndex("by_review", (q) => q.eq("reviewId", review.reviewId))
        .unique();
      if (existing === null) {
        await ctx.db.insert("gbpReviews", { ...review, fetchedAt: now });
        newReviews += 1;
      } else {
        await ctx.db.patch(existing._id, { ...review, fetchedAt: now });
      }
    }

    return { written: args.reviews.length, newReviews };
  },
});

export const sync = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!isConfigured(googleOAuth)) {
      await ctx.runMutation(internal.syncRuns.recordSkipped, {
        source: "gbp",
        reason: "Google OAuth is not configured.",
      });
      await ctx.runMutation(internal.alerts.raise, {
        kind: "credential_missing",
        severity: "warning",
        source: "gbp",
        title: "Google is not connected",
        body: "The Business Profile, the website and Search Console all read through one Google credential, and it has not been set. docs/SETUP.md step 1 covers all three at once.",
        dedupeKey: "credential:google",
      });
      return null;
    }

    const days = args.days ?? syncWindowDays();
    const range = syncWindow(Date.now(), days);
    const { accountName, locationName } = gbpTarget();

    const runId = await ctx.runMutation(internal.syncRuns.start, {
      source: "gbp",
      daysRequested: days,
    });

    try {
      const token = await getGoogleToken();
      const rows = await fetchDailyMetrics(token, locationName, range);
      const written = await ctx.runMutation(internal.profile.upsertDaily, {
        rows,
      });

      // Reviews are best-effort. The v4 My Business API is a different, older
      // generation of this product, and its failure must not take the daily
      // metrics — which have already succeeded — down with it.
      let reviewNote: string | undefined;
      try {
        const result = await fetchReviews(token, accountName, locationName);
        const { newReviews } = await ctx.runMutation(
          internal.profile.upsertReviews,
          {
            reviews: result.reviews.map((review) => ({
              reviewId: review.reviewId,
              rating: review.rating,
              replied: review.replied,
              createdAt: review.createdAt,
              ...defined("comment", review.comment?.slice(0, 2000)),
              ...defined("authorName", review.authorName),
              ...defined("authorPhotoUrl", review.authorPhotoUrl),
              ...defined("updatedAt", review.updatedAt),
              ...defined("repliedAt", review.repliedAt),
            })),
          },
        );

        // Only after the first sync has established a baseline: a fresh
        // deployment importing 137 historical reviews must not raise 137 alerts.
        if (newReviews > 0 && result.reviews.length > newReviews) {
          await ctx.runMutation(internal.alerts.raise, {
            kind: "new_review",
            severity: "info",
            source: "gbp",
            title:
              newReviews === 1
                ? "New Google review"
                : `${newReviews} new Google reviews`,
            body: "Worth replying to — a reply is public and shows up to everyone reading the profile.",
            dedupeKey: `reviews:${new Date().toISOString().slice(0, 10)}`,
          });
        }
      } catch (error) {
        reviewNote = `Daily metrics synced. Reviews failed: ${
          error instanceof Error ? error.message : String(error)
        }`;
      }

      await ctx.runMutation(internal.syncRuns.finish, {
        runId,
        status: reviewNote === undefined ? "ok" : "partial",
        rowsWritten: written,
        ...defined("error", reviewNote),
      });
      await ctx.runMutation(internal.alerts.resolve, { dedupeKey: "sync:gbp" });
      await ctx.runMutation(internal.alerts.resolve, {
        dedupeKey: "credential:google",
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
        source: "gbp",
        title: "Google Business Profile sync failed",
        body: message.slice(0, 600),
        dedupeKey: "sync:gbp",
      });
    }

    return null;
  },
});

/* --------------------------------------------------------------------- read */

export const daily = query({
  args: { start: v.string(), end: v.string() },
  returns: v.array(gbpRow),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("gbpDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", args.start).lte("date", args.end),
      )
      .collect();
    return rows.map((row) => ({
      date: row.date,
      ...defined("impressionsMapsDesktop", row.impressionsMapsDesktop),
      ...defined("impressionsMapsMobile", row.impressionsMapsMobile),
      ...defined("impressionsSearchDesktop", row.impressionsSearchDesktop),
      ...defined("impressionsSearchMobile", row.impressionsSearchMobile),
      ...defined("callClicks", row.callClicks),
      ...defined("websiteClicks", row.websiteClicks),
      ...defined("directionRequests", row.directionRequests),
      ...defined("conversations", row.conversations),
      ...defined("bookings", row.bookings),
    }));
  },
});

/**
 * The rating and count, derived from the stored reviews rather than stored as a
 * number of their own.
 *
 * This is a deliberate echo of a standing rule on the website project: the rating
 * shown anywhere must be the rating the profile would show, and the way to
 * guarantee that is to never hold a second copy of it that can drift.
 */
export const reviewSummary = query({
  args: {},
  returns: v.object({
    count: v.number(),
    averageRating: v.union(v.number(), v.null()),
    unreplied: v.number(),
    latestAt: v.union(v.number(), v.null()),
  }),
  handler: async (ctx) => {
    await assertSignedIn(ctx);
    const reviews = await ctx.db
      .query("gbpReviews")
      .withIndex("by_created")
      .collect();
    if (reviews.length === 0) {
      return { count: 0, averageRating: null, unreplied: 0, latestAt: null };
    }
    const total = reviews.reduce((acc, review) => acc + review.rating, 0);
    const latest = reviews.reduce(
      (acc, review) => Math.max(acc, review.createdAt),
      Number.NEGATIVE_INFINITY,
    );
    return {
      count: reviews.length,
      averageRating: Math.round((total / reviews.length) * 100) / 100,
      unreplied: reviews.filter((review) => !review.replied).length,
      latestAt: Number.isFinite(latest) ? latest : null,
    };
  },
});

export const recentReviews = query({
  args: { limit: v.optional(v.number()) },
  returns: v.array(
    v.object({
      _id: v.id("gbpReviews"),
      reviewId: v.string(),
      rating: v.number(),
      comment: v.optional(v.string()),
      authorName: v.optional(v.string()),
      authorPhotoUrl: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.optional(v.number()),
      replied: v.boolean(),
      repliedAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("gbpReviews")
      .withIndex("by_created")
      .order("desc")
      .take(Math.min(args.limit ?? 20, 100));
    return rows.map(stripInternals);
  },
});
