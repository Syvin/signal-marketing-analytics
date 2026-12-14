import { z } from "zod";

import { eachDay, type DateRange } from "./dates";
import { bearer, requestJson, query } from "./fetchJson";

/**
 * Google Business Profile — the Performance API for daily metrics, and the
 * legacy v4 My Business API for reviews.
 *
 * Two quirks of this API drive the code below and both are easy to get wrong:
 *
 *  1. **Counts come back as strings.** They are int64 on the wire, so JSON
 *     carries them as `"12"`. Parsed with `z.coerce.number()` rather than cast.
 *  2. **A zero day is an absent day.** The API omits `value` entirely when a
 *     metric was zero, so the series has holes where the business had a quiet
 *     Tuesday. Left as-is, a chart would interpolate over them and a monthly
 *     total would silently under-count. `toDailyRows` fills every requested day
 *     with an explicit 0, which is the true value.
 *
 * Reviews live on a different host and a different API generation. That one is
 * on Google's deprecation track, so `fetchReviews` is written to fail softly —
 * the caller records it as a skipped leg and every other GBP number survives.
 */

const PERFORMANCE_HOST = "https://businessprofileperformance.googleapis.com/v1";
const LEGACY_HOST = "https://mybusiness.googleapis.com/v4";

/**
 * The metrics worth pulling, mapped onto our column names. Ordering is the
 * display order on the GBP page: how people found the business, then what they
 * did about it.
 */
export const DAILY_METRICS = {
  BUSINESS_IMPRESSIONS_DESKTOP_MAPS: "impressionsMapsDesktop",
  BUSINESS_IMPRESSIONS_MOBILE_MAPS: "impressionsMapsMobile",
  BUSINESS_IMPRESSIONS_DESKTOP_SEARCH: "impressionsSearchDesktop",
  BUSINESS_IMPRESSIONS_MOBILE_SEARCH: "impressionsSearchMobile",
  CALL_CLICKS: "callClicks",
  WEBSITE_CLICKS: "websiteClicks",
  BUSINESS_DIRECTION_REQUESTS: "directionRequests",
  BUSINESS_CONVERSATIONS: "conversations",
  BUSINESS_BOOKINGS: "bookings",
} as const;

export type DailyMetricKey = keyof typeof DAILY_METRICS;
export type DailyColumn = (typeof DAILY_METRICS)[DailyMetricKey];

const datedValue = z.object({
  date: z.object({
    year: z.number(),
    month: z.number(),
    day: z.number(),
  }),
  /** Absent means zero — see the note above. */
  value: z.coerce.number().optional(),
});

const timeSeriesResponse = z.object({
  multiDailyMetricTimeSeries: z
    .array(
      z.object({
        dailyMetricTimeSeries: z
          .array(
            z.object({
              dailyMetric: z.string(),
              timeSeries: z
                .object({ datedValues: z.array(datedValue).optional() })
                .optional(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
});

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export type GbpDailyRow = {
  readonly date: string;
} & Partial<Record<DailyColumn, number>>;

/**
 * Fetch the daily series and return one row per requested day.
 *
 * Every day in `range` appears in the output, even if the API returned nothing
 * for it, so the caller never has to decide whether a hole means zero or means
 * unknown. For this API it always means zero.
 */
export async function fetchDailyMetrics(
  token: string,
  locationName: string,
  range: DateRange,
): Promise<GbpDailyRow[]> {
  const [startYear, startMonth, startDay] = range.start.split("-").map(Number);
  const [endYear, endMonth, endDay] = range.end.split("-").map(Number);

  const params: Record<string, string | number | undefined> = {
    "dailyRange.start_date.year": startYear,
    "dailyRange.start_date.month": startMonth,
    "dailyRange.start_date.day": startDay,
    "dailyRange.end_date.year": endYear,
    "dailyRange.end_date.month": endMonth,
    "dailyRange.end_date.day": endDay,
  };

  // Repeated query parameter, which URLSearchParams.set cannot express.
  const metrics = Object.keys(DAILY_METRICS)
    .map((metric) => `dailyMetrics=${metric}`)
    .join("&");

  const url = `${PERFORMANCE_HOST}/${locationName}:fetchMultiDailyMetricsTimeSeries${query(params)}&${metrics}`;

  const payload = await requestJson(
    url,
    timeSeriesResponse,
    "GBP fetchMultiDailyMetricsTimeSeries",
    { headers: bearer(token) },
  );

  const byDate = new Map<string, Record<string, number>>();
  for (const day of eachDay(range)) byDate.set(day, {});

  for (const group of payload.multiDailyMetricTimeSeries ?? []) {
    for (const series of group.dailyMetricTimeSeries ?? []) {
      // Looked up as an open record rather than cast to `DailyMetricKey`: the
      // cast would assert that Google only ever returns metrics we model, and
      // the guard below — the thing that survives Google adding one — would be
      // dead code the compiler could see through.
      const lookup: Record<string, DailyColumn | undefined> = DAILY_METRICS;
      const column = lookup[series.dailyMetric];
      if (column === undefined) continue; // A metric Google added that we do not model.
      for (const entry of series.timeSeries?.datedValues ?? []) {
        const date = `${entry.date.year}-${pad(entry.date.month)}-${pad(entry.date.day)}`;
        const row = byDate.get(date);
        if (row === undefined) continue; // Outside the requested window.
        row[column] = entry.value ?? 0;
      }
    }
  }

  return [...byDate.entries()].map(([date, values]) => {
    const row: GbpDailyRow = { date };
    // Absent metrics are filled with 0 because this API's silence means zero.
    for (const column of Object.values(DAILY_METRICS)) {
      (row as Record<string, number | string>)[column] = values[column] ?? 0;
    }
    return row;
  });
}

/* ---------------------------------------------------------------- reviews */

const STAR_RATING: Record<string, number> = {
  ONE: 1,
  TWO: 2,
  THREE: 3,
  FOUR: 4,
  FIVE: 5,
};

const reviewSchema = z.object({
  reviewId: z.string(),
  reviewer: z
    .object({
      displayName: z.string().optional(),
      profilePhotoUrl: z.string().optional(),
    })
    .optional(),
  starRating: z.string().optional(),
  comment: z.string().optional(),
  createTime: z.string(),
  updateTime: z.string().optional(),
  reviewReply: z
    .object({
      comment: z.string().optional(),
      updateTime: z.string().optional(),
    })
    .optional(),
});

const reviewsResponse = z.object({
  reviews: z.array(reviewSchema).optional(),
  averageRating: z.number().optional(),
  totalReviewCount: z.number().optional(),
  nextPageToken: z.string().optional(),
});

export type GbpReview = {
  readonly reviewId: string;
  readonly rating: number;
  readonly comment: string | undefined;
  readonly authorName: string | undefined;
  readonly authorPhotoUrl: string | undefined;
  readonly createdAt: number;
  readonly updatedAt: number | undefined;
  readonly replied: boolean;
  readonly repliedAt: number | undefined;
};

export type ReviewsResult = {
  readonly reviews: readonly GbpReview[];
  /** Google's own totals — the authority for what the site is allowed to claim. */
  readonly averageRating: number | undefined;
  readonly totalReviewCount: number | undefined;
};

const REVIEW_PAGE_SIZE = 50;
/** Enough for several years of reviews at the business's rate; bounded so a paging bug cannot loop. */
const MAX_REVIEW_PAGES = 20;

export async function fetchReviews(
  token: string,
  accountName: string,
  locationName: string,
): Promise<ReviewsResult> {
  // The Performance API names a location `locations/123`; v4 wants it nested
  // under the account. Accept either spelling of the input.
  const bareLocation = locationName.replace(/^locations\//, "");
  const base = `${LEGACY_HOST}/${accountName}/locations/${bareLocation}/reviews`;

  const collected: GbpReview[] = [];
  let pageToken: string | undefined;
  let averageRating: number | undefined;
  let totalReviewCount: number | undefined;

  for (let page = 0; page < MAX_REVIEW_PAGES; page += 1) {
    const url = `${base}${query({ pageSize: REVIEW_PAGE_SIZE, pageToken })}`;
    const payload = await requestJson(url, reviewsResponse, "GBP reviews", {
      headers: bearer(token),
    });

    averageRating = payload.averageRating ?? averageRating;
    totalReviewCount = payload.totalReviewCount ?? totalReviewCount;

    for (const review of payload.reviews ?? []) {
      const rating = STAR_RATING[review.starRating ?? ""];
      // A review with no parseable star rating is skipped rather than scored 0 —
      // a fabricated 0 would drag the average down and the average is a claim
      // the website republishes.
      if (rating === undefined) continue;

      collected.push({
        reviewId: review.reviewId,
        rating,
        comment: review.comment,
        authorName: review.reviewer?.displayName,
        authorPhotoUrl: review.reviewer?.profilePhotoUrl,
        createdAt: Date.parse(review.createTime),
        updatedAt:
          review.updateTime === undefined
            ? undefined
            : Date.parse(review.updateTime),
        replied: review.reviewReply !== undefined,
        repliedAt:
          review.reviewReply?.updateTime === undefined
            ? undefined
            : Date.parse(review.reviewReply.updateTime),
      });
    }

    pageToken = payload.nextPageToken;
    if (pageToken === undefined) break;
  }

  return { reviews: collected, averageRating, totalReviewCount };
}
