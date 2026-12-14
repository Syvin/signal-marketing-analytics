import { v } from "convex/values";

import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  query,
  type ActionCtx,
} from "./_generated/server";
import { assertSignedIn } from "./access";
import { syncWindow } from "./lib/dates";
import {
  isConfigured,
  metaApiVersion,
  metaTargets,
  metaToken,
  syncWindowDays,
} from "./lib/env";
import {
  fetchInstagramMedia,
  fetchPagePosts,
  instagramInsights,
  pageInsights,
  toDailyRows,
  type InsightsResult,
  type SocialPost,
} from "./lib/meta";
import { defined, stripInternals } from "./lib/optional";
import { socialPlatform } from "./schema";

/**
 * The Meta leg — Facebook Page and Instagram.
 *
 * They share one access token and therefore fail together when it expires, but
 * they are still run and recorded as two independent legs. A Page that reports
 * fine while Instagram's `instagram_manage_insights` permission lapses is a
 * common and specific failure, and it should read as that rather than as "Meta
 * is broken".
 */

/** Posts are fetched over a longer window than metrics: engagement accrues for weeks. */
const POST_LOOKBACK_DAYS = 60;

type Platform = "facebook" | "instagram";

const dailyRow = v.object({
  date: v.string(),
  impressions: v.optional(v.number()),
  reach: v.optional(v.number()),
  engagements: v.optional(v.number()),
  profileViews: v.optional(v.number()),
  followers: v.optional(v.number()),
  followerChange: v.optional(v.number()),
});

const postRow = v.object({
  postId: v.string(),
  publishedAt: v.number(),
  permalink: v.optional(v.string()),
  caption: v.optional(v.string()),
  mediaType: v.optional(v.string()),
  thumbnailUrl: v.optional(v.string()),
  impressions: v.optional(v.number()),
  reach: v.optional(v.number()),
  likes: v.optional(v.number()),
  comments: v.optional(v.number()),
  shares: v.optional(v.number()),
  saved: v.optional(v.number()),
});

/* --------------------------------------------------------------------- write */

export const upsertDaily = internalMutation({
  args: { platform: socialPlatform, rows: v.array(dailyRow) },
  returns: v.number(),
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const row of args.rows) {
      const existing = await ctx.db
        .query("socialDaily")
        .withIndex("by_platform_date", (q) =>
          q.eq("platform", args.platform).eq("date", row.date),
        )
        .unique();

      // `patch`, not `replace`: a re-sync that comes back without a metric Meta
      // used to return must not erase the value we already have for that day.
      if (existing === null) {
        await ctx.db.insert("socialDaily", {
          platform: args.platform,
          ...row,
          fetchedAt: now,
        });
      } else {
        await ctx.db.patch(existing._id, { ...row, fetchedAt: now });
      }
    }
    return args.rows.length;
  },
});

export const upsertPosts = internalMutation({
  args: { platform: socialPlatform, posts: v.array(postRow) },
  returns: v.number(),
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const post of args.posts) {
      const existing = await ctx.db
        .query("socialPosts")
        .withIndex("by_post", (q) =>
          q.eq("platform", args.platform).eq("postId", post.postId),
        )
        .unique();

      if (existing === null) {
        await ctx.db.insert("socialPosts", {
          platform: args.platform,
          ...post,
          fetchedAt: now,
        });
      } else {
        await ctx.db.patch(existing._id, { ...post, fetchedAt: now });
      }
    }
    return args.posts.length;
  },
});

/* ---------------------------------------------------------------------- sync */

export const sync = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!isConfigured(metaToken)) {
      for (const platform of ["facebook", "instagram"] as const) {
        await ctx.runMutation(internal.syncRuns.recordSkipped, {
          source: platform,
          reason: "META_ACCESS_TOKEN is not set.",
        });
      }
      await ctx.runMutation(internal.alerts.raise, {
        kind: "credential_missing",
        severity: "warning",
        source: "facebook",
        title: "Meta is not connected",
        body: "Facebook and Instagram are missing because META_ACCESS_TOKEN has not been set. docs/SETUP.md step 2 has the five-minute version.",
        dedupeKey: "credential:meta",
      });
      return null;
    }

    const token = metaToken();
    const version = metaApiVersion();
    const { pageId, instagramUserId } = metaTargets();
    const days = args.days ?? syncWindowDays();
    const now = Date.now();
    const range = syncWindow(now, days);
    const postsSince = syncWindow(now, POST_LOOKBACK_DAYS).start;

    await runLeg(ctx, "facebook", days, async () => ({
      insights: await pageInsights(version, pageId, token, range),
      posts: await fetchPagePosts(version, pageId, token, postsSince),
    }));

    if (instagramUserId !== undefined) {
      await runLeg(ctx, "instagram", days, async () => ({
        insights: await instagramInsights(
          version,
          instagramUserId,
          token,
          range,
        ),
        posts: await fetchInstagramMedia(
          version,
          instagramUserId,
          token,
          postsSince,
        ),
      }));
    }

    return null;
  },
});

const LABEL: Record<Platform, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
};

async function runLeg(
  ctx: ActionCtx,
  platform: Platform,
  days: number,
  fetchAll: () => Promise<{ insights: InsightsResult; posts: SocialPost[] }>,
): Promise<void> {
  const runId = await ctx.runMutation(internal.syncRuns.start, {
    source: platform,
    daysRequested: days,
  });

  try {
    const { insights, posts } = await fetchAll();

    const rows = toDailyRows(insights).map((row) => ({
      date: row.date,
      ...row.values,
    }));
    const written = await ctx.runMutation(internal.social.upsertDaily, {
      platform,
      rows,
    });
    await ctx.runMutation(internal.social.upsertPosts, {
      platform,
      posts: posts.map((post) => ({
        postId: post.postId,
        publishedAt: post.publishedAt,
        ...defined("permalink", post.permalink),
        ...defined("caption", post.caption?.slice(0, 500)),
        ...defined("mediaType", post.mediaType),
        ...defined("thumbnailUrl", post.thumbnailUrl),
        ...defined("impressions", post.impressions),
        ...defined("reach", post.reach),
        ...defined("likes", post.likes),
        ...defined("comments", post.comments),
        ...defined("shares", post.shares),
        ...defined("saved", post.saved),
      })),
    });

    // A leg that returned SOME metrics is `partial`, never `ok`. That distinction
    // is the entire point of tracking `missingMetrics`: it turns a Meta
    // deprecation into a notification today rather than a flat line noticed in
    // six weeks.
    await ctx.runMutation(internal.syncRuns.finish, {
      runId,
      status: insights.unavailable.length > 0 ? "partial" : "ok",
      rowsWritten: written,
      missingMetrics: [...insights.unavailable],
    });

    await ctx.runMutation(internal.alerts.resolve, {
      dedupeKey: `sync:${platform}`,
    });
    await ctx.runMutation(internal.alerts.resolve, {
      dedupeKey: "credential:meta",
    });

    if (insights.unavailable.length > 0) {
      await ctx.runMutation(internal.alerts.raise, {
        kind: "metric_unavailable",
        severity: "info",
        source: platform,
        title: `${LABEL[platform]} stopped reporting some metrics`,
        body: `Meta refused: ${insights.unavailable.join(", ")}. Metrics are usually retired at a Graph API version boundary — check Meta's changelog, then bump META_API_VERSION or drop the metric from lib/meta.ts. Everything else synced normally.`,
        dedupeKey: `metrics:${platform}:${[...insights.unavailable].sort().join(",")}`,
      });
    }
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
      source: platform,
      title: `${LABEL[platform]} sync failed`,
      body: message.slice(0, 600),
      dedupeKey: `sync:${platform}`,
    });
  }
}

/* --------------------------------------------------------------------- read */

export const daily = query({
  args: { start: v.string(), end: v.string() },
  returns: v.array(
    v.object({
      platform: socialPlatform,
      date: v.string(),
      impressions: v.optional(v.number()),
      reach: v.optional(v.number()),
      engagements: v.optional(v.number()),
      profileViews: v.optional(v.number()),
      followers: v.optional(v.number()),
      followerChange: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("socialDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", args.start).lte("date", args.end),
      )
      .collect();
    return rows.map((row) => ({
      platform: row.platform,
      date: row.date,
      ...defined("impressions", row.impressions),
      ...defined("reach", row.reach),
      ...defined("engagements", row.engagements),
      ...defined("profileViews", row.profileViews),
      ...defined("followers", row.followers),
      ...defined("followerChange", row.followerChange),
    }));
  },
});

/**
 * `sinceDays` rather than a `since` timestamp, because the caller would have to
 * compute `Date.now()` during render to supply one — which React's purity rule
 * rightly rejects, and which would hand Convex a different argument on every
 * pass and resubscribe the query each time. The clock belongs on this side.
 */
export const topPosts = query({
  args: { sinceDays: v.optional(v.number()), limit: v.optional(v.number()) },
  returns: v.array(
    v.object({
      _id: v.id("socialPosts"),
      platform: socialPlatform,
      postId: v.string(),
      publishedAt: v.number(),
      permalink: v.optional(v.string()),
      caption: v.optional(v.string()),
      mediaType: v.optional(v.string()),
      thumbnailUrl: v.optional(v.string()),
      impressions: v.optional(v.number()),
      reach: v.optional(v.number()),
      likes: v.optional(v.number()),
      comments: v.optional(v.number()),
      shares: v.optional(v.number()),
      saved: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const since = Date.now() - Math.max(args.sinceDays ?? 60, 1) * 86_400_000;
    const rows = await ctx.db
      .query("socialPosts")
      .withIndex("by_published", (q) => q.gte("publishedAt", since))
      .order("desc")
      .take(Math.min(args.limit ?? 50, 200));
    return rows.map(stripInternals);
  },
});
