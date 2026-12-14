import { z } from "zod";

import { addDays, toIsoDate, toUnixSeconds, type DateRange } from "./dates";
import { ApiError, query, requestJson } from "./fetchJson";

/**
 * Facebook Page and Instagram insights, via the Graph API.
 *
 * This is the least stable boundary in the app and the code is shaped around
 * that rather than around the happy path. Three decisions are worth explaining
 * because each one costs an extra request and each one buys something specific:
 *
 * **1. One metric per request.**
 * Graph rejects an entire insights call if any single metric in it is invalid,
 * and Meta retires page metrics between versions without warning. A batched
 * request for five metrics therefore has five independent ways to return nothing
 * at all. Asking for them one at a time means a retired metric costs only itself,
 * and the caller learns exactly which one died — that list goes into
 * `syncRuns.missingMetrics`, which is the early-warning system for the next
 * deprecation. At ten requests a day, the cost is nil.
 *
 * **2. `end_time` is shifted back a day.**
 * For `period=day`, Graph stamps each value with the END of the period it covers:
 * the bucket labelled `2026-09-02T07:00:00+0000` is Monday the 1st. Storing it
 * under the label would put every number on the wrong day and make the whole
 * dashboard disagree with Meta's own by exactly 24 hours. `bucketDate` is the one
 * place that correction lives.
 *
 * **3. Nothing is defaulted to zero.**
 * A metric Meta did not return is `undefined` all the way into the database. See
 * the note at the top of `schema.ts` for why that distinction is load-bearing.
 */

const GRAPH = "https://graph.facebook.com";

/** Page-level metrics, in display order. */
export const PAGE_METRICS = {
  page_impressions: "impressions",
  page_impressions_unique: "reach",
  page_post_engagements: "engagements",
  page_views_total: "profileViews",
  page_fans: "followers",
} as const;

/**
 * Instagram metrics. `impressions` is on Meta's way out in favour of `views`, so
 * both are requested; whichever answers wins, and if both answer `views` is
 * preferred because that is the one with a future.
 */
export const IG_METRICS = {
  reach: "reach",
  impressions: "impressions",
  views: "impressions",
  profile_views: "profileViews",
  follower_count: "followerChange",
} as const;

export type MetricColumn =
  | "impressions"
  | "reach"
  | "engagements"
  | "profileViews"
  | "followers"
  | "followerChange";

const insightsResponse = z.object({
  data: z.array(
    z.object({
      name: z.string(),
      period: z.string().optional(),
      values: z
        .array(
          z.object({
            // A breakdown metric returns an object here; we only read scalars.
            value: z.union([z.number(), z.record(z.string(), z.unknown())]),
            end_time: z.string().optional(),
          }),
        )
        .optional(),
    }),
  ),
});

/**
 * Graph's `period=day` values are stamped with the end of the period, so the day
 * the number describes is the day before the stamp. Getting this wrong shifts
 * every series by 24 hours against Meta's own reporting.
 */
export function bucketDate(endTime: string): string | null {
  const ms = Date.parse(endTime);
  if (!Number.isFinite(ms)) return null;
  return addDays(toIsoDate(ms), -1);
}

export type MetricSeries = {
  readonly column: MetricColumn;
  readonly points: ReadonlyMap<string, number>;
};

export type InsightsResult = {
  readonly series: readonly MetricSeries[];
  /** Metrics the API refused. Surfaced so a deprecation is visible, not silent. */
  readonly unavailable: readonly string[];
};

async function fetchOneMetric(
  version: string,
  objectId: string,
  metric: string,
  token: string,
  range: DateRange,
): Promise<ReadonlyMap<string, number> | null> {
  const url = `${GRAPH}/${version}/${objectId}/insights${query({
    metric,
    period: "day",
    // `until` is exclusive of the final bucket's start, so it is pushed a day
    // past the requested end to make the range inclusive.
    since: toUnixSeconds(range.start),
    until: toUnixSeconds(addDays(range.end, 1)),
    access_token: token,
  })}`;

  let payload: z.infer<typeof insightsResponse>;
  try {
    payload = await requestJson(
      url,
      insightsResponse,
      `Meta insights ${metric}`,
      {
        // Retrying a rejected metric cannot help, and a 4xx here is the expected
        // outcome for a deprecated one.
        retries: 1,
      },
    );
  } catch (error) {
    // An auth failure is the caller's problem — it means the token is dead and
    // every other metric will fail too, so it must not be swallowed as "this one
    // metric is unavailable".
    if (error instanceof ApiError && error.isAuthFailure) throw error;
    return null;
  }

  const entry = payload.data.find((item) => item.name === metric);
  if (entry === undefined) return null;

  const points = new Map<string, number>();
  for (const value of entry.values ?? []) {
    if (typeof value.value !== "number") continue;
    if (value.end_time === undefined) continue;
    const date = bucketDate(value.end_time);
    if (date === null) continue;
    points.set(date, value.value);
  }
  return points;
}

async function fetchInsights(
  version: string,
  objectId: string,
  token: string,
  range: DateRange,
  metrics: Readonly<Record<string, MetricColumn>>,
): Promise<InsightsResult> {
  const names = Object.keys(metrics);
  const results = await Promise.all(
    names.map(async (metric) => ({
      metric,
      points: await fetchOneMetric(version, objectId, metric, token, range),
    })),
  );

  const byColumn = new Map<MetricColumn, Map<string, number>>();
  const unavailable: string[] = [];

  for (const { metric, points } of results) {
    if (points === null) {
      unavailable.push(metric);
      continue;
    }
    const column = metrics[metric];
    if (column === undefined) continue;
    const existing = byColumn.get(column);
    if (existing === undefined) {
      byColumn.set(column, new Map(points));
    } else {
      // Two metrics mapping to one column (impressions/views): the later one in
      // declaration order wins, which is why `views` is listed after `impressions`.
      for (const [date, value] of points) existing.set(date, value);
    }
  }

  return {
    series: [...byColumn.entries()].map(([column, points]) => ({
      column,
      points,
    })),
    unavailable,
  };
}

export function pageInsights(
  version: string,
  pageId: string,
  token: string,
  range: DateRange,
): Promise<InsightsResult> {
  return fetchInsights(version, pageId, token, range, PAGE_METRICS);
}

export function instagramInsights(
  version: string,
  igUserId: string,
  token: string,
  range: DateRange,
): Promise<InsightsResult> {
  return fetchInsights(version, igUserId, token, range, IG_METRICS);
}

/** Collapse the per-metric series into one row per day. */
export function toDailyRows(
  result: InsightsResult,
): { date: string; values: Partial<Record<MetricColumn, number>> }[] {
  const byDate = new Map<string, Partial<Record<MetricColumn, number>>>();
  for (const series of result.series) {
    for (const [date, value] of series.points) {
      const row = byDate.get(date) ?? {};
      row[series.column] = value;
      byDate.set(date, row);
    }
  }
  return [...byDate.entries()]
    .map(([date, values]) => ({ date, values }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/* ------------------------------------------------------------------- posts */

export type SocialPost = {
  readonly postId: string;
  readonly publishedAt: number;
  readonly permalink: string | undefined;
  readonly caption: string | undefined;
  readonly mediaType: string | undefined;
  readonly thumbnailUrl: string | undefined;
  readonly impressions: number | undefined;
  readonly reach: number | undefined;
  readonly likes: number | undefined;
  readonly comments: number | undefined;
  readonly shares: number | undefined;
  readonly saved: number | undefined;
};

const pagePostsResponse = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      message: z.string().optional(),
      created_time: z.string(),
      permalink_url: z.string().optional(),
      full_picture: z.string().optional(),
      shares: z.object({ count: z.number() }).optional(),
      likes: z
        .object({ summary: z.object({ total_count: z.number() }) })
        .optional(),
      comments: z
        .object({ summary: z.object({ total_count: z.number() }) })
        .optional(),
    }),
  ),
});

const POST_METRICS = ["post_impressions", "post_impressions_unique"] as const;

export async function fetchPagePosts(
  version: string,
  pageId: string,
  token: string,
  since: string,
  limit = 25,
): Promise<SocialPost[]> {
  const url = `${GRAPH}/${version}/${pageId}/posts${query({
    fields:
      "id,message,created_time,permalink_url,full_picture,shares,likes.summary(true),comments.summary(true)",
    since: toUnixSeconds(since),
    limit,
    access_token: token,
  })}`;

  const payload = await requestJson(url, pagePostsResponse, "Meta page posts");

  // Sequential rather than a fan-out: post insights are the heaviest thing this
  // app asks Graph for, and a burst of them is what trips the page-level rate
  // limit. A handful of posts a week does not need the concurrency.
  const posts: SocialPost[] = [];
  for (const post of payload.data) {
    const insights = await fetchPostInsights(
      version,
      post.id,
      token,
      POST_METRICS,
    );
    posts.push({
      postId: post.id,
      publishedAt: Date.parse(post.created_time),
      permalink: post.permalink_url,
      caption: post.message,
      mediaType: undefined,
      thumbnailUrl: post.full_picture,
      impressions: insights.post_impressions,
      reach: insights.post_impressions_unique,
      likes: post.likes?.summary.total_count,
      comments: post.comments?.summary.total_count,
      shares: post.shares?.count,
      saved: undefined,
    });
  }
  return posts;
}

const lifetimeInsights = z.object({
  data: z.array(
    z.object({
      name: z.string(),
      values: z.array(
        z.object({
          value: z.union([z.number(), z.record(z.string(), z.unknown())]),
        }),
      ),
    }),
  ),
});

async function fetchPostInsights(
  version: string,
  objectId: string,
  token: string,
  metrics: readonly string[],
): Promise<Record<string, number | undefined>> {
  const url = `${GRAPH}/${version}/${objectId}/insights${query({
    metric: metrics.join(","),
    access_token: token,
  })}`;

  try {
    const payload = await requestJson(
      url,
      lifetimeInsights,
      "Meta post insights",
      {
        retries: 1,
      },
    );
    const out: Record<string, number | undefined> = {};
    for (const entry of payload.data) {
      const first = entry.values[0];
      if (first !== undefined && typeof first.value === "number") {
        out[entry.name] = first.value;
      }
    }
    return out;
  } catch (error) {
    if (error instanceof ApiError && error.isAuthFailure) throw error;
    // Post-level insights disappear for older or boosted posts. The post itself
    // is still worth storing with its like and comment counts.
    return {};
  }
}

const igMediaResponse = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      caption: z.string().optional(),
      media_type: z.string().optional(),
      media_url: z.string().optional(),
      thumbnail_url: z.string().optional(),
      permalink: z.string().optional(),
      timestamp: z.string(),
      like_count: z.number().optional(),
      comments_count: z.number().optional(),
    }),
  ),
});

const IG_MEDIA_METRICS = ["reach", "saved", "shares"] as const;

export async function fetchInstagramMedia(
  version: string,
  igUserId: string,
  token: string,
  since: string,
  limit = 25,
): Promise<SocialPost[]> {
  const url = `${GRAPH}/${version}/${igUserId}/media${query({
    fields:
      "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count",
    since: toUnixSeconds(since),
    limit,
    access_token: token,
  })}`;

  const payload = await requestJson(
    url,
    igMediaResponse,
    "Meta instagram media",
  );

  const posts: SocialPost[] = [];
  for (const media of payload.data) {
    const insights = await fetchPostInsights(
      version,
      media.id,
      token,
      IG_MEDIA_METRICS,
    );
    posts.push({
      postId: media.id,
      publishedAt: Date.parse(media.timestamp),
      permalink: media.permalink,
      caption: media.caption,
      mediaType: media.media_type,
      thumbnailUrl: media.thumbnail_url ?? media.media_url,
      impressions: undefined,
      reach: insights.reach,
      likes: media.like_count,
      comments: media.comments_count,
      shares: insights.shares,
      saved: insights.saved,
    });
  }
  return posts;
}
