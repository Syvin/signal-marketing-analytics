import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Signal — one business, five sources, one funnel.
 *
 * Rules this file enforces, inherited from the Optic Engine rewrite:
 *  - no `v.any()` anywhere; every enum is a `v.union(v.literal(...))`
 *  - every table that holds a day of data is keyed by an ISO `YYYY-MM-DD` string,
 *    never a timestamp, because "which day was this" must not depend on the
 *    reader's timezone
 *  - every metric that a source may or may not return is `v.optional(v.number())`
 *    rather than defaulted to 0. A missing metric and a genuine zero are
 *    different facts, and the UI is built to say so.
 *
 * That last rule is the one that matters most here. Meta retires page-level
 * metrics between Graph API versions and Instagram has been migrating
 * `impressions` to `views`; a schema that stores 0 for "Meta stopped returning
 * this" produces a chart that reads as a collapse in reach. Optional means the
 * chart breaks its line and the card says "not reported", which is true.
 */

/* --------------------------------------------------------------- vocabulary */

/** Every external system this app reads. One row per leg of the daily sync. */
export const source = v.union(
  v.literal("facebook"),
  v.literal("instagram"),
  v.literal("gbp"),
  v.literal("ga4"),
  v.literal("gsc"),
  v.literal("ghl"),
);

export const socialPlatform = v.union(
  v.literal("facebook"),
  v.literal("instagram"),
);

export const severity = v.union(
  v.literal("info"),
  v.literal("warning"),
  v.literal("critical"),
);

export const syncStatus = v.union(
  v.literal("ok"),
  v.literal("partial"),
  v.literal("error"),
  v.literal("skipped"),
);

export const alertKind = v.union(
  v.literal("sync_error"),
  v.literal("credential_missing"),
  v.literal("metric_unavailable"),
  v.literal("anomaly"),
  v.literal("stale_data"),
  v.literal("new_review"),
  v.literal("lead_drought"),
);

/**
 * The funnel stage a metric belongs to. Stored on nothing — it is the vocabulary
 * the read layer assembles the overview from, and it lives here so the stages are
 * defined once rather than restated in each page.
 */
export const funnelStage = v.union(
  v.literal("reach"),
  v.literal("interest"),
  v.literal("leads"),
  v.literal("booked"),
  v.literal("won"),
);

/** Opportunity status as GoHighLevel reports it. */
export const opportunityStatus = v.union(
  v.literal("open"),
  v.literal("won"),
  v.literal("lost"),
  v.literal("abandoned"),
);

export default defineSchema({
  ...authTables,

  /* ------------------------------------------------------------------ social */

  /**
   * One row per platform per day. `reach` is people, `impressions` is times seen;
   * they are different questions and the app never adds them together.
   *
   * Facebook and Instagram share this table rather than getting one each: every
   * chart that draws them draws both, and a union table is what makes "total
   * social reach" a query rather than a join.
   */
  socialDaily: defineTable({
    platform: socialPlatform,
    date: v.string(),
    impressions: v.optional(v.number()),
    reach: v.optional(v.number()),
    engagements: v.optional(v.number()),
    profileViews: v.optional(v.number()),
    /** Total audience at end of day — a level, not a daily count. */
    followers: v.optional(v.number()),
    /** Net change on the day, where the platform reports it separately. */
    followerChange: v.optional(v.number()),
    postsPublished: v.optional(v.number()),
    fetchedAt: v.number(),
  })
    .index("by_platform_date", ["platform", "date"])
    .index("by_date", ["date"]),

  /**
   * Post-level performance, kept because the daily totals cannot answer "which
   * post did that". Held for the retention window in `lib/retention.ts`.
   */
  socialPosts: defineTable({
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
    fetchedAt: v.number(),
  })
    .index("by_post", ["platform", "postId"])
    .index("by_published", ["publishedAt"]),

  /* --------------------------------------------------- google business profile */

  /**
   * The Business Profile Performance API splits impressions four ways
   * (maps/search x desktop/mobile) and the split is worth keeping: "found us on
   * Maps on a phone" and "found us in Search on a desktop" are different
   * customers. The overview sums them; the GBP page shows the split.
   *
   * The action metrics below are the ones that actually predict a phone call.
   */
  gbpDaily: defineTable({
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
    fetchedAt: v.number(),
  }).index("by_date", ["date"]),

  /**
   * Reviews are a level, not a series: the app stores each review once and
   * derives the rating and count from the set, so the number on a page is always
   * the number the profile would show. Nothing here is ever rewritten — see the
   * standing rule in the project notes.
   */
  gbpReviews: defineTable({
    reviewId: v.string(),
    rating: v.number(),
    comment: v.optional(v.string()),
    authorName: v.optional(v.string()),
    authorPhotoUrl: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
    replied: v.boolean(),
    repliedAt: v.optional(v.number()),
    fetchedAt: v.number(),
  })
    .index("by_review", ["reviewId"])
    .index("by_created", ["createdAt"]),

  /* ----------------------------------------------------------------- website */

  /** GA4, one row per day. */
  siteDaily: defineTable({
    date: v.string(),
    sessions: v.optional(v.number()),
    totalUsers: v.optional(v.number()),
    newUsers: v.optional(v.number()),
    engagedSessions: v.optional(v.number()),
    averageSessionDuration: v.optional(v.number()),
    keyEvents: v.optional(v.number()),
    fetchedAt: v.number(),
  }).index("by_date", ["date"]),

  /** GA4 default channel grouping, one row per channel per day. */
  siteChannelDaily: defineTable({
    date: v.string(),
    channel: v.string(),
    sessions: v.number(),
    totalUsers: v.number(),
    keyEvents: v.optional(v.number()),
    fetchedAt: v.number(),
  })
    .index("by_date", ["date"])
    .index("by_channel_date", ["channel", "date"]),

  /**
   * Landing pages, stored as a snapshot over a window rather than per day: nobody
   * asks what a single page did last Tuesday, and per-day rows for 50 pages is
   * 18,000 rows a year to answer a question no one has.
   */
  sitePages: defineTable({
    windowStart: v.string(),
    windowEnd: v.string(),
    path: v.string(),
    sessions: v.number(),
    totalUsers: v.number(),
    keyEvents: v.optional(v.number()),
    fetchedAt: v.number(),
  }).index("by_window", ["windowStart", "windowEnd"]),

  /* --------------------------------------------------------- search console */

  /**
   * `ctr` is a fraction (0.042), `position` is the average rank. Search Console
   * lags roughly three days; `lib/periods.ts` is the only place that knows it.
   */
  searchDaily: defineTable({
    date: v.string(),
    clicks: v.number(),
    impressions: v.number(),
    ctr: v.number(),
    position: v.number(),
    fetchedAt: v.number(),
  }).index("by_date", ["date"]),

  /** Top queries and pages over a window, same reasoning as `sitePages`. */
  searchTerms: defineTable({
    windowStart: v.string(),
    windowEnd: v.string(),
    dimension: v.union(v.literal("query"), v.literal("page")),
    value: v.string(),
    clicks: v.number(),
    impressions: v.number(),
    ctr: v.number(),
    position: v.number(),
    fetchedAt: v.number(),
  })
    .index("by_window_dimension", ["windowStart", "windowEnd", "dimension"])
    .index("by_dimension_value", ["dimension", "value"]),

  /* ------------------------------------------------------------------- leads */

  /**
   * One row per contact created in GoHighLevel. This is the table the business
   * actually cares about: everything above it is a claim about how many people
   * saw the business, and this is how many of them asked for a price.
   *
   * `source` is GHL's own contact source string ("FMM Facebook Lead Form", a
   * website form name, null for a call). `channel` is that string mapped onto a
   * stable vocabulary by `lib/attribution.ts` — mapped, not overwritten, so a new
   * source that the mapping does not know about is visible as itself rather than
   * silently bucketed into "Other".
   */
  leads: defineTable({
    contactId: v.string(),
    createdAt: v.number(),
    date: v.string(),
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    postalCode: v.optional(v.string()),
    source: v.optional(v.string()),
    channel: v.string(),
    medium: v.optional(v.string()),
    utmSource: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
    tags: v.array(v.string()),
    fetchedAt: v.number(),
  })
    .index("by_contact", ["contactId"])
    .index("by_created", ["createdAt"])
    .index("by_date", ["date"])
    .index("by_channel_date", ["channel", "date"]),

  /**
   * A daily count per channel, written alongside `leads` so the overview chart is
   * one indexed read rather than a scan over every contact ever created. The
   * detail table reads `leads`; every chart reads this.
   */
  leadsDaily: defineTable({
    date: v.string(),
    channel: v.string(),
    count: v.number(),
    fetchedAt: v.number(),
  })
    .index("by_date", ["date"])
    .index("by_channel_date", ["channel", "date"]),

  /**
   * Where the pipeline stood on a given day. A snapshot rather than an event log
   * because GoHighLevel does not expose stage-transition history — so this is the
   * honest shape of what can actually be known, and it still answers "is work
   * piling up before the estimate?" when read across days.
   */
  pipelineSnapshots: defineTable({
    date: v.string(),
    pipelineId: v.string(),
    pipelineName: v.string(),
    stageId: v.string(),
    stageName: v.string(),
    stagePosition: v.number(),
    count: v.number(),
    value: v.number(),
    fetchedAt: v.number(),
  })
    .index("by_date", ["date"])
    .index("by_pipeline_date", ["pipelineId", "date"]),

  /** Opportunities that changed status, for won/lost counting and revenue. */
  opportunities: defineTable({
    opportunityId: v.string(),
    pipelineId: v.string(),
    pipelineName: v.string(),
    stageId: v.string(),
    stageName: v.string(),
    status: opportunityStatus,
    monetaryValue: v.number(),
    contactId: v.optional(v.string()),
    contactName: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    date: v.string(),
    fetchedAt: v.number(),
  })
    .index("by_opportunity", ["opportunityId"])
    .index("by_status_date", ["status", "date"])
    .index("by_updated", ["updatedAt"]),

  /* ----------------------------------------------------------- observability */

  /**
   * One row per leg per run. This is what the Settings page renders, and it is
   * the difference between "reach is down" and "the Meta token expired" — which
   * look identical on a chart and could not be less alike.
   *
   * `missingMetrics` carries the metrics a source accepted the request for but
   * did not return. That is the Meta-deprecation early-warning system.
   */
  syncRuns: defineTable({
    source,
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
    status: syncStatus,
    daysRequested: v.optional(v.number()),
    rowsWritten: v.optional(v.number()),
    missingMetrics: v.optional(v.array(v.string())),
    error: v.optional(v.string()),
  })
    .index("by_source_started", ["source", "startedAt"])
    .index("by_started", ["startedAt"]),

  alerts: defineTable({
    kind: alertKind,
    severity,
    source: v.optional(source),
    title: v.string(),
    body: v.string(),
    createdAt: v.number(),
    readAt: v.optional(v.number()),
    /** Stops one broken credential raising the same alert every morning. */
    dedupeKey: v.string(),
  })
    .index("by_created", ["createdAt"])
    .index("by_dedupe", ["dedupeKey"])
    .index("by_unread", ["readAt"]),
});
