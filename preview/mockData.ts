/**
 * Sample data for the static preview build.
 *
 * Every shape here mirrors the `returns:` validator of the matching Convex query
 * in `convex/*.ts` exactly — a wrong shape crashes a page, so this file is the
 * schema restated in data. Numbers are sized for a residential/commercial
 * painting contractor in a small US town: social reach in the low
 * thousands a day, 30–120 site sessions, 2–6 leads with a weekend spike, single
 * figures of Google Business Profile calls.
 *
 * Two things are deliberately imperfect, because the real app is built to show
 * them and a preview that hides them would misrepresent it:
 *
 *  - Some optional metrics are ABSENT rather than zero (Meta stopped returning
 *    Instagram impressions; GA4 dropped a day). The charts break their line and
 *    the cards read "—", which is the honest rendering of "not reported".
 *  - Google Business Profile is failing on a 0 QPM quota error and its data is
 *    five days behind, so the stale banner, the alert list and the Settings page
 *    all show their real failure states. Everything else is healthy.
 */

/* ------------------------------------------------------------------ helpers */

const DAY_MS = 86_400_000;

function isoOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function msOf(date: string): number {
  return Date.parse(`${date}T12:00:00Z`);
}

export function addDays(date: string, delta: number): string {
  return isoOf(msOf(date) + delta * DAY_MS);
}

export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    out.push(cursor);
    if (out.length > 800) break;
  }
  return out;
}

function dayOfWeek(date: string): number {
  return new Date(msOf(date)).getUTCDay();
}

/** Deterministic 0..1 from a string, so every query agrees about every day. */
function rnd(seed: string): number {
  let h = 2_166_136_261;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 16_777_619);
  }
  return ((h >>> 0) % 100_000) / 100_000;
}

function span(seed: string, lo: number, hi: number): number {
  return Math.round(lo + rnd(seed) * (hi - lo));
}

function pick<T>(seed: string, options: readonly T[]): T {
  const index = Math.floor(rnd(seed) * options.length) % options.length;
  return options[index] as T;
}

function sumDefined(values: readonly (number | undefined)[]): number | undefined {
  const present = values.filter((value): value is number => value !== undefined);
  return present.length === 0
    ? undefined
    : present.reduce((acc, value) => acc + value, 0);
}

function nullable(value: number | undefined): number | null {
  return value === undefined ? null : value;
}

/* ------------------------------------------------------------- the calendar */

export const TODAY = isoOf(Date.now());
/** Every window ends yesterday — today is still being written. */
export const YESTERDAY = addDays(TODAY, -1);
const HISTORY_START = addDays(YESTERDAY, -400);

function daysAgo(date: string): number {
  return Math.round((msOf(YESTERDAY) - msOf(date)) / DAY_MS);
}

/** Meta returned nothing at all on these two days. The lines break there. */
const META_OUTAGE = new Set([addDays(YESTERDAY, -11), addDays(YESTERDAY, -12)]);
/** GA4 dropped a day of processing. `sessions` is absent, not zero. */
const GA4_GAP = new Set([addDays(YESTERDAY, -17)]);
/** Instagram impressions retired at a Graph API boundary ~60 days ago. */
const IG_IMPRESSIONS_RETIRED_AFTER = addDays(YESTERDAY, -60);
/** The Business Profile sync has been failing since then — no rows since. */
export const GBP_LATEST = addDays(YESTERDAY, -5);
/** Search Console finalises on a lag; nothing for the last three days. */
export const GSC_LATEST = addDays(YESTERDAY, -3);

/* ----------------------------------------------------------------- social */

export type SocialPlatform = "facebook" | "instagram";

export type SocialDailyRow = {
  platform: SocialPlatform;
  date: string;
  impressions?: number;
  reach?: number;
  engagements?: number;
  profileViews?: number;
  followers?: number;
  followerChange?: number;
};

function socialRow(platform: SocialPlatform, date: string): SocialDailyRow {
  const row: SocialDailyRow = { platform, date };
  if (META_OUTAGE.has(date)) return row;

  const weekend = dayOfWeek(date) === 0 || dayOfWeek(date) === 6;
  const age = daysAgo(date);
  const base = platform === "facebook" ? 1040 : 660;
  // Gentle growth toward the present, so period-over-period deltas are real.
  const trend = 1 - age * 0.0013;
  const reach = Math.max(
    40,
    Math.round(
      base * trend * (0.72 + 0.56 * rnd(`${platform}r${date}`)) * (weekend ? 0.84 : 1),
    ),
  );
  row.reach = reach;

  const impressionsRetired =
    platform === "instagram" && date > IG_IMPRESSIONS_RETIRED_AFTER;
  if (!impressionsRetired) {
    row.impressions = Math.round(reach * (1.35 + 0.7 * rnd(`${platform}i${date}`)));
  }

  row.engagements = Math.round(reach * (0.028 + 0.042 * rnd(`${platform}e${date}`)));
  row.profileViews = span(`${platform}p${date}`, 4, platform === "facebook" ? 34 : 58);

  const followerBase = platform === "facebook" ? 1286 : 924;
  row.followers = Math.round(followerBase - age * (platform === "facebook" ? 0.42 : 0.61));
  row.followerChange = span(`${platform}fc${date}`, -1, platform === "facebook" ? 3 : 5);
  return row;
}

export function socialDaily(start: string, end: string): SocialDailyRow[] {
  const days = eachDay(
    start < HISTORY_START ? HISTORY_START : start,
    end > YESTERDAY ? YESTERDAY : end,
  );
  return days.flatMap((date) => [
    socialRow("facebook", date),
    socialRow("instagram", date),
  ]);
}

export type SocialPost = {
  _id: string;
  platform: SocialPlatform;
  postId: string;
  publishedAt: number;
  permalink?: string;
  caption?: string;
  mediaType?: string;
  thumbnailUrl?: string;
  impressions?: number;
  reach?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saved?: number;
};

const CAPTIONS: readonly string[] = [
  "Cabinet refinishing wrapped in Riverside — same doors, sprayed satin white, back on the hinges in four days.",
  "Exterior repaint on a 1990s colonial in Bowie. Two coats of Duration over a full power wash and 40 feet of new caulk.",
  "Before and after: a Croom kitchen that had not been painted since it was built.",
  "Deck and railing refinish in Brandywine ahead of the rain we have been promised all week.",
  "Interior repaint, whole main floor, Accessible Beige. The trim is what sells it.",
  "Commercial job this week — a Waldorf office suite turned around over a weekend so nobody lost a workday.",
  "Colour of the month in the shop: Evergreen Fog. Three customers picked it in a row.",
  "Popcorn ceiling removal plus a skim coat in Clinton. Dust containment is most of the job.",
  "Garage floor epoxy in Riverside. Two-day cure and you can park on it.",
  "New build touch-up package in Oak Meadows — punch list cleared in one visit.",
  "Front door refinish, Fort Washington. Black satin, brass hardware back on the same day.",
  "Crown moulding and a full trim repaint in Accokeek.",
  "Pressure wash and soft wash on vinyl siding in Dunkirk before we quoted the repaint.",
  "Basement conversion in Riverside: primer on bare drywall, two finish coats, done in three days.",
];

export const socialPosts: SocialPost[] = CAPTIONS.map((caption, index) => {
  const platform: SocialPlatform = index % 2 === 0 ? "facebook" : "instagram";
  const date = addDays(YESTERDAY, -(index * 4 + 1));
  const seed = `post${index}`;
  // Boosted and older posts lose their post-level insights: reach is absent,
  // and the UI shows the likes and comments rather than dropping the row.
  const insightsGone = index === 3 || index === 9;
  const reach = span(seed, 420, 3100);
  return {
    _id: `post_${String(index).padStart(3, "0")}`,
    platform,
    postId: `${platform}_${String(1_800_000 + index * 137)}`,
    publishedAt: msOf(date),
    permalink: `https://www.${platform === "facebook" ? "facebook" : "instagram"}.com/examplepainting/posts/${String(index)}`,
    caption,
    mediaType: index % 3 === 0 ? "VIDEO" : "IMAGE",
    ...(insightsGone ? {} : { reach, impressions: Math.round(reach * 1.6) }),
    likes: span(`${seed}l`, 6, 142),
    comments: span(`${seed}c`, 0, 24),
    shares: span(`${seed}s`, 0, 11),
    saved: span(`${seed}v`, 0, 19),
  };
});

/* ------------------------------------------------ google business profile */

export type GbpRow = {
  date: string;
  impressionsMapsDesktop?: number;
  impressionsMapsMobile?: number;
  impressionsSearchDesktop?: number;
  impressionsSearchMobile?: number;
  callClicks?: number;
  websiteClicks?: number;
  directionRequests?: number;
  conversations?: number;
  bookings?: number;
};

function gbpRow(date: string): GbpRow {
  const weekend = dayOfWeek(date) === 0 || dayOfWeek(date) === 6;
  const age = daysAgo(date);
  const scale = (1 - age * 0.0009) * (weekend ? 0.8 : 1);
  const row: GbpRow = {
    date,
    impressionsMapsMobile: Math.round(span(`gmm${date}`, 96, 188) * scale),
    impressionsSearchMobile: Math.round(span(`gsm${date}`, 68, 141) * scale),
    impressionsMapsDesktop: Math.round(span(`gmd${date}`, 7, 27) * scale),
    impressionsSearchDesktop: Math.round(span(`gsd${date}`, 16, 49) * scale),
    callClicks: span(`gc${date}`, 0, 7),
    websiteClicks: span(`gw${date}`, 2, 14),
    directionRequests: span(`gd${date}`, 0, 6),
  };
  // `conversations` only arrives on days the listing's messaging was on, and
  // `bookings` never arrives at all — this profile has no booking provider.
  if (rnd(`gconv${date}`) > 0.35) row.conversations = span(`gcv${date}`, 0, 3);
  return row;
}

export function gbpDaily(start: string, end: string): GbpRow[] {
  const from = start < HISTORY_START ? HISTORY_START : start;
  const to = end > GBP_LATEST ? GBP_LATEST : end;
  if (to < from) return [];
  return eachDay(from, to).map(gbpRow);
}

export type Review = {
  _id: string;
  reviewId: string;
  rating: number;
  comment?: string;
  authorName?: string;
  authorPhotoUrl?: string;
  createdAt: number;
  updatedAt?: number;
  replied: boolean;
  repliedAt?: number;
};

const REVIEW_SEED: readonly {
  rating: number;
  author: string;
  comment?: string;
  replied: boolean;
  daysBack: number;
}[] = [
  {
    rating: 5,
    author: "Denise W.",
    comment:
      "They repainted the whole downstairs and the trim work is spotless. Showed up when they said they would, every day.",
    replied: false,
    daysBack: 2,
  },
  {
    rating: 5,
    author: "Marcus T.",
    comment:
      "Cabinet refinish in our kitchen. Looks like new cabinetry for a fraction of what we were quoted to replace them.",
    replied: false,
    daysBack: 6,
  },
  {
    rating: 5,
    author: "Angela R.",
    comment: "Exterior of our house in Bowie. Prep work was thorough and the crew was polite.",
    replied: true,
    daysBack: 11,
  },
  { rating: 4, author: "Kevin B.", replied: true, daysBack: 16 },
  {
    rating: 5,
    author: "Priya S.",
    comment: "Quick, clean, fair price. Second time we have used them.",
    replied: true,
    daysBack: 23,
  },
  {
    rating: 5,
    author: "Tom H.",
    comment:
      "Handled a tricky two-storey stairwell nobody else wanted to quote. No mess left behind.",
    replied: true,
    daysBack: 31,
  },
  {
    rating: 4,
    author: "Lisa M.",
    comment: "Good work overall. Start date slipped a couple of days because of rain.",
    replied: true,
    daysBack: 38,
  },
  {
    rating: 5,
    author: "Carlton J.",
    comment: "Deck and railings look better than when the house was built.",
    replied: true,
    daysBack: 47,
  },
  {
    rating: 5,
    author: "Renee P.",
    comment: "Office suite painted over a weekend so we did not lose a day of work.",
    replied: true,
    daysBack: 58,
  },
  {
    rating: 5,
    author: "Darryl A.",
    comment: "Fair estimate, no surprises on the invoice.",
    replied: true,
    daysBack: 69,
  },
  {
    rating: 5,
    author: "Monica F.",
    comment: "Popcorn ceilings gone and the skim coat is flat as glass.",
    replied: true,
    daysBack: 82,
  },
  {
    rating: 4,
    author: "Greg N.",
    comment: "Solid crew. Would use again for the exterior next spring.",
    replied: true,
    daysBack: 96,
  },
];

export const reviews: Review[] = REVIEW_SEED.map((seed, index) => {
  const createdAt = msOf(addDays(YESTERDAY, -seed.daysBack));
  return {
    _id: `review_${String(index).padStart(3, "0")}`,
    reviewId: `AbFvOq${String(90_000 + index * 731)}`,
    rating: seed.rating,
    ...(seed.comment === undefined ? {} : { comment: seed.comment }),
    authorName: seed.author,
    createdAt,
    replied: seed.replied,
    ...(seed.replied ? { repliedAt: createdAt + 2 * DAY_MS } : {}),
  };
});

/** The profile's lifetime totals, not just the reviews held in detail above. */
export const reviewSummary = {
  count: 47,
  averageRating: 4.8,
  unreplied: reviews.filter((review) => !review.replied).length,
  latestAt: reviews[0]?.createdAt ?? null,
};

/* ----------------------------------------------------------------- website */

export type SiteRow = {
  date: string;
  sessions?: number;
  totalUsers?: number;
  newUsers?: number;
  engagedSessions?: number;
  averageSessionDuration?: number;
  keyEvents?: number;
};

function siteRow(date: string): SiteRow {
  const row: SiteRow = { date };
  if (GA4_GAP.has(date)) return row;

  const weekend = dayOfWeek(date) === 0 || dayOfWeek(date) === 6;
  const age = daysAgo(date);
  const sessions = Math.max(
    12,
    Math.round(
      span(`ses${date}`, 34, 118) * (1 - age * 0.0011) * (weekend ? 0.78 : 1),
    ),
  );
  row.sessions = sessions;
  row.totalUsers = Math.round(sessions * (0.76 + 0.12 * rnd(`usr${date}`)));
  row.newUsers = Math.round((row.totalUsers ?? 0) * (0.62 + 0.18 * rnd(`new${date}`)));
  row.engagedSessions = Math.round(sessions * (0.52 + 0.22 * rnd(`eng${date}`)));
  row.averageSessionDuration = span(`dur${date}`, 48, 214);
  // The "Request an estimate" key event was only marked as one in GA4 about
  // seven weeks ago. Before that the metric is absent, not zero.
  if (age < 50) row.keyEvents = span(`ke${date}`, 0, 5);
  return row;
}

export function siteDaily(start: string, end: string): SiteRow[] {
  const from = start < HISTORY_START ? HISTORY_START : start;
  const to = end > YESTERDAY ? YESTERDAY : end;
  if (to < from) return [];
  return eachDay(from, to).map(siteRow);
}

const CHANNEL_MIX: readonly { channel: string; share: number }[] = [
  { channel: "Organic Search", share: 0.41 },
  { channel: "Direct", share: 0.22 },
  { channel: "Organic Social", share: 0.16 },
  { channel: "Referral", share: 0.09 },
  { channel: "Unassigned", share: 0.07 },
  { channel: "(other)", share: 0.05 },
];

export function siteChannels(
  start: string,
  end: string,
): { channel: string; sessions: number; totalUsers: number }[] {
  const rows = siteDaily(start, end);
  const sessions = rows.reduce((acc, row) => acc + (row.sessions ?? 0), 0);
  const users = rows.reduce((acc, row) => acc + (row.totalUsers ?? 0), 0);
  return CHANNEL_MIX.map((entry) => ({
    channel: entry.channel,
    sessions: Math.round(sessions * entry.share),
    totalUsers: Math.round(users * entry.share),
  }));
}

export const landingPages: readonly {
  path: string;
  sessions: number;
  totalUsers: number;
  keyEvents?: number;
}[] = [
  { path: "/", sessions: 612, totalUsers: 498, keyEvents: 24 },
  { path: "/interior-painting", sessions: 274, totalUsers: 231, keyEvents: 17 },
  { path: "/exterior-painting", sessions: 238, totalUsers: 201, keyEvents: 14 },
  { path: "/cabinet-refinishing", sessions: 196, totalUsers: 172, keyEvents: 19 },
  { path: "/free-estimate", sessions: 158, totalUsers: 141, keyEvents: 41 },
  { path: "/service-areas/upper-marlboro-md", sessions: 131, totalUsers: 118, keyEvents: 6 },
  { path: "/service-areas/bowie-md", sessions: 104, totalUsers: 94, keyEvents: 5 },
  { path: "/gallery", sessions: 96, totalUsers: 80 },
  { path: "/service-areas/waldorf-md", sessions: 88, totalUsers: 79, keyEvents: 3 },
  { path: "/commercial-painting", sessions: 74, totalUsers: 65, keyEvents: 4 },
  { path: "/deck-staining", sessions: 61, totalUsers: 55, keyEvents: 2 },
  { path: "/about", sessions: 52, totalUsers: 47 },
  { path: "/reviews", sessions: 44, totalUsers: 40 },
  { path: "/contact", sessions: 39, totalUsers: 36, keyEvents: 8 },
  { path: "/blog/how-long-does-exterior-paint-last-in-maryland", sessions: 31, totalUsers: 30 },
];

export type SearchRow = {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

function searchRow(date: string): SearchRow {
  const impressions = span(`imp${date}`, 186, 540);
  const clicks = Math.max(0, Math.round(impressions * (0.028 + 0.05 * rnd(`clk${date}`))));
  return {
    date,
    clicks,
    impressions,
    ctr: impressions === 0 ? 0 : clicks / impressions,
    position: 7.4 + rnd(`pos${date}`) * 8.1,
  };
}

export function searchDaily(start: string, end: string): SearchRow[] {
  const from = start < HISTORY_START ? HISTORY_START : start;
  const to = end > GSC_LATEST ? GSC_LATEST : end;
  if (to < from) return [];
  return eachDay(from, to).map(searchRow);
}

const SEARCH_TERM_SEED: readonly [string, number, number, number][] = [
  ["house painters upper marlboro", 84, 1_240, 3.1],
  ["interior painting bowie md", 61, 980, 4.4],
  ["cabinet refinishing maryland", 47, 1_610, 6.8],
  ["painting contractor upper marlboro md", 39, 520, 2.6],
  ["exterior house painting prince georges county", 31, 870, 7.9],
  ["kitchen cabinet painters near me", 28, 2_340, 11.2],
  ["example painting co", 26, 190, 1.2],
  ["commercial painters waldorf md", 22, 640, 8.3],
  ["deck staining upper marlboro", 19, 410, 5.7],
  ["popcorn ceiling removal maryland", 17, 730, 9.6],
  ["how much to paint a house interior maryland", 15, 1_180, 12.4],
  ["painters clinton md", 14, 380, 6.1],
  ["best painters in southern maryland", 12, 920, 10.8],
  ["cabinet painting vs replacing cost", 11, 1_460, 14.2],
  ["exterior painters brandywine md", 9, 260, 5.9],
  ["drywall repair and painting upper marlboro", 8, 300, 7.2],
  ["garage floor epoxy upper marlboro md", 7, 210, 8.8],
  ["licensed painting contractor md", 6, 540, 13.1],
  ["painters accokeek md", 5, 170, 6.4],
  ["free painting estimate maryland", 5, 480, 15.6],
  ["fence staining prince georges county", 4, 220, 11.9],
  ["office painting waldorf", 3, 140, 9.4],
  ["trim and baseboard painting cost", 3, 610, 18.3],
  ["painters fort washington md", 2, 160, 12.7],
  ["when to repaint exterior maryland", 2, 390, 16.5],
];

export function searchTerms(
  dimension: "query" | "page",
  limit: number,
): {
  value: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  windowStart: string;
  windowEnd: string;
}[] {
  const windowEnd = GSC_LATEST;
  const windowStart = addDays(windowEnd, -27);
  const source =
    dimension === "query"
      ? SEARCH_TERM_SEED
      : landingPages.map(
          (page, index): [string, number, number, number] => [
            `https://example-painting.com${page.path}`,
            Math.round(page.sessions * 0.34),
            page.sessions * 9,
            2.4 + index * 0.8,
          ],
        );
  return source.slice(0, limit).map(([value, clicks, impressions, position]) => ({
    value,
    clicks,
    impressions,
    ctr: impressions === 0 ? 0 : clicks / impressions,
    position,
    windowStart,
    windowEnd,
  }));
}

/* ------------------------------------------------------------------- leads */

export type Lead = {
  _id: string;
  contactId: string;
  createdAt: number;
  date: string;
  name?: string;
  phone?: string;
  email?: string;
  postalCode?: string;
  source?: string;
  channel: string;
  tags: string[];
};

const FIRST_NAMES = [
  "Denise", "Marcus", "Angela", "Kevin", "Priya", "Tom", "Lisa", "Carlton",
  "Renee", "Darryl", "Monica", "Greg", "Yolanda", "Andre", "Shanice", "Bill",
  "Evelyn", "Hector", "Nadia", "Curtis", "Tanya", "Rob", "Simone", "Elijah",
] as const;

const LAST_INITIALS = [
  "W.", "T.", "R.", "B.", "S.", "H.", "M.", "J.", "P.", "A.", "F.", "N.",
  "C.", "D.", "G.", "L.",
] as const;

const ZIPS = ["20772", "20774", "20721", "20715", "20613", "20735", "20601", "20744"] as const;

const SOURCE_TO_CHANNEL: readonly { source: string; channel: string; weight: number }[] = [
  { source: "Website form — Free Estimate", channel: "Website form", weight: 26 },
  { source: "FMM Facebook Lead Form", channel: "Facebook", weight: 17 },
  { source: "Google Business Profile — call", channel: "Google Business Profile", weight: 16 },
  { source: "instagram dm", channel: "Instagram", weight: 11 },
  { source: "Inbound phone call", channel: "Phone call", weight: 10 },
  { source: "Referral — past customer", channel: "Referral", weight: 8 },
  { source: "Nextdoor recommendation", channel: "Nextdoor", weight: 6 },
  { source: "organic search", channel: "Organic search", weight: 6 },
];

const WEIGHTED_SOURCES = SOURCE_TO_CHANNEL.flatMap((entry) =>
  Array.from({ length: entry.weight }, () => entry),
);

function leadsOnDay(date: string): number {
  const dow = dayOfWeek(date);
  const weekend = dow === 0 || dow === 6;
  const base = span(`lead${date}`, 2, 6);
  return weekend ? base + span(`leadw${date}`, 1, 3) : base;
}

/** Every lead of the last 400 days, newest first. */
export const leads: Lead[] = eachDay(HISTORY_START, YESTERDAY)
  .flatMap((date) =>
    Array.from({ length: leadsOnDay(date) }, (_unused, index): Lead => {
      const seed = `${date}#${String(index)}`;
      const mapping = pick(seed, WEIGHTED_SOURCES);
      const named = rnd(`nm${seed}`) > 0.12;
      const first = pick(`f${seed}`, FIRST_NAMES);
      const last = pick(`l${seed}`, LAST_INITIALS);
      const phone = `(301) ${String(span(`p1${seed}`, 200, 989))}-${String(span(`p2${seed}`, 1000, 9989))}`;
      return {
        _id: `lead_${date}_${String(index)}`,
        contactId: `ghl_${String(span(`cid${seed}`, 100_000, 999_999))}`,
        createdAt: msOf(date) + span(`t${seed}`, 0, 43_200) * 1000 - 21_600_000,
        date,
        ...(named ? { name: `${first} ${last}` } : {}),
        phone,
        ...(named
          ? { email: `${first.toLowerCase()}.${last.replace(".", "").toLowerCase()}@example.com` }
          : {}),
        postalCode: pick(`z${seed}`, ZIPS),
        source: mapping.source,
        channel: mapping.channel,
        tags: rnd(`tg${seed}`) > 0.6 ? ["estimate-requested"] : [],
      };
    }),
  )
  .sort((a, b) => b.createdAt - a.createdAt);

export function leadsBetween(start: string, end: string): Lead[] {
  return leads.filter((lead) => lead.date >= start && lead.date <= end);
}

export function leadCountsByChannel(
  start: string,
  end: string,
): { channel: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const lead of leadsBetween(start, end)) {
    counts.set(lead.channel, (counts.get(lead.channel) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([channel, count]) => ({ channel, count }))
    .sort((a, b) => b.count - a.count);
}

export const pipeline: readonly {
  pipelineId: string;
  pipelineName: string;
  stageId: string;
  stageName: string;
  stagePosition: number;
  count: number;
  value: number;
  booked: boolean;
}[] = [
  {
    pipelineId: "pl_residential",
    pipelineName: "Residential estimates",
    stageId: "st_new",
    stageName: "New lead",
    stagePosition: 0,
    count: 11,
    value: 0,
    booked: false,
  },
  {
    pipelineId: "pl_residential",
    pipelineName: "Residential estimates",
    stageId: "st_contacted",
    stageName: "Contacted",
    stagePosition: 1,
    count: 8,
    value: 21_400,
    booked: false,
  },
  {
    pipelineId: "pl_residential",
    pipelineName: "Residential estimates",
    stageId: "st_scheduled",
    stageName: "Estimate scheduled",
    stagePosition: 2,
    count: 6,
    value: 34_800,
    booked: true,
  },
  {
    pipelineId: "pl_residential",
    pipelineName: "Residential estimates",
    stageId: "st_sent",
    stageName: "Proposal sent",
    stagePosition: 3,
    count: 7,
    value: 52_900,
    booked: true,
  },
  {
    pipelineId: "pl_residential",
    pipelineName: "Residential estimates",
    stageId: "st_followup",
    stageName: "Follow up",
    stagePosition: 4,
    count: 4,
    value: 26_150,
    booked: false,
  },
  {
    pipelineId: "pl_commercial",
    pipelineName: "Commercial",
    stageId: "st_c_inquiry",
    stageName: "Inquiry",
    stagePosition: 0,
    count: 3,
    value: 0,
    booked: false,
  },
  {
    pipelineId: "pl_commercial",
    pipelineName: "Commercial",
    stageId: "st_c_walk",
    stageName: "Site walk appointment",
    stagePosition: 1,
    count: 2,
    value: 41_000,
    booked: true,
  },
  {
    pipelineId: "pl_commercial",
    pipelineName: "Commercial",
    stageId: "st_c_bid",
    stageName: "Proposal sent",
    stagePosition: 2,
    count: 2,
    value: 68_500,
    booked: true,
  },
];

/**
 * Outcomes scale with the window, the way counting rows between two dates does.
 * Roughly one win in five leads at an average ticket a little under $4,000.
 */
export function outcomes(start: string, end: string): {
  won: number;
  wonValue: number;
  lost: number;
  booked: number;
} {
  const leadCount = leadsBetween(start, end).length;
  const won = Math.round(leadCount * 0.19);
  const lost = Math.round(leadCount * 0.14);
  const booked = Math.round(leadCount * 0.41);
  const averageTicket = 3_860;
  return {
    won,
    wonValue: Math.round(won * averageTicket * (0.92 + 0.16 * rnd(`won${start}${end}`))),
    lost,
    booked,
  };
}

/* ------------------------------------------------------- the overview query */

export type Stage = {
  key: "reach" | "interest" | "leads" | "booked" | "won";
  label: string;
  definition: string;
  value: number | null;
  previous: number | null;
  overlapping: boolean;
  components: { label: string; value: number | null; definition: string }[];
};

type PeriodTotals = {
  socialReach: number | undefined;
  gbpImpressions: number | undefined;
  gbpCallClicks: number | undefined;
  gbpWebsiteClicks: number | undefined;
  gbpDirectionRequests: number | undefined;
  siteSessions: number | undefined;
  searchClicks: number | undefined;
  leads: number;
  booked: number;
  won: number;
  wonValue: number;
};

function totalsFor(start: string, end: string): PeriodTotals {
  const social = socialDaily(start, end);
  const gbp = gbpDaily(start, end);
  const site = siteDaily(start, end);
  const search = searchDaily(start, end);
  const result = outcomes(start, end);
  return {
    socialReach: sumDefined(social.map((row) => row.reach)),
    gbpImpressions: sumDefined(
      gbp.flatMap((row) => [
        row.impressionsMapsDesktop,
        row.impressionsMapsMobile,
        row.impressionsSearchDesktop,
        row.impressionsSearchMobile,
      ]),
    ),
    gbpCallClicks: sumDefined(gbp.map((row) => row.callClicks)),
    gbpWebsiteClicks: sumDefined(gbp.map((row) => row.websiteClicks)),
    gbpDirectionRequests: sumDefined(gbp.map((row) => row.directionRequests)),
    siteSessions: sumDefined(site.map((row) => row.sessions)),
    searchClicks: search.length === 0 ? undefined : search.reduce((a, r) => a + r.clicks, 0),
    leads: leadsBetween(start, end).length,
    booked: result.booked,
    won: result.won,
    wonValue: result.wonValue,
  };
}

function stageValues(totals: PeriodTotals): Record<Stage["key"], number | undefined> {
  return {
    reach: sumDefined([totals.socialReach, totals.gbpImpressions]),
    interest: sumDefined([totals.siteSessions]),
    leads: totals.leads,
    booked: totals.booked,
    won: totals.won,
  };
}

function ratio(top: number, bottom: number): number | null {
  return top === 0 ? null : bottom / top;
}

export function overview(daysArg: number | undefined) {
  const days = daysArg ?? 28;
  const end = YESTERDAY;
  const start = addDays(end, -(days - 1));
  const previousEnd = addDays(start, -1);
  const previousStart = addDays(previousEnd, -(days - 1));

  const current = totalsFor(start, end);
  const previous = totalsFor(previousStart, previousEnd);
  const now = stageValues(current);
  const before = stageValues(previous);

  const stages: Stage[] = [
    {
      key: "reach",
      label: "Reach",
      definition:
        "People who saw the business on social, plus times the business appeared in Google Search or Maps. Two systems that cannot see each other, so the same person may be counted twice.",
      value: nullable(now.reach),
      previous: nullable(before.reach),
      overlapping: true,
      components: [
        {
          label: "Social reach",
          value: nullable(current.socialReach),
          definition: "Unique accounts that saw a Facebook or Instagram post.",
        },
        {
          label: "Profile impressions",
          value: nullable(current.gbpImpressions),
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
      value: nullable(now.interest),
      previous: nullable(before.interest),
      overlapping: false,
      components: [
        {
          label: "Sessions",
          value: nullable(current.siteSessions),
          definition: "GA4 sessions on example-painting.com.",
        },
        {
          label: "Search clicks",
          value: nullable(current.searchClicks),
          definition: "Clicks from Google search results, per Search Console.",
        },
        {
          label: "Profile calls",
          value: nullable(current.gbpCallClicks),
          definition: "Taps on the call button in the Google Business Profile.",
        },
        {
          label: "Profile site clicks",
          value: nullable(current.gbpWebsiteClicks),
          definition: "Clicks through to the website from the Google Business Profile.",
        },
        {
          label: "Direction requests",
          value: nullable(current.gbpDirectionRequests),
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
    from: Stage["key"];
    to: Stage["key"];
    crossSystem: boolean;
  }[] = [
    { from: "reach", to: "interest", crossSystem: true },
    { from: "interest", to: "leads", crossSystem: true },
    { from: "leads", to: "booked", crossSystem: false },
    { from: "booked", to: "won", crossSystem: false },
  ];

  const links = boundaries.map((link) => {
    const top = now[link.from];
    const bottom = now[link.to];
    return {
      from: link.from,
      to: link.to,
      crossSystem: link.crossSystem,
      indicator:
        top === undefined || bottom === undefined ? null : ratio(top, bottom),
    };
  });

  const socialByDate = new Map<string, number | undefined>();
  for (const row of socialDaily(start, end)) {
    const previousValue = socialByDate.get(row.date);
    socialByDate.set(row.date, sumDefined([previousValue, row.reach]));
  }
  const gbpByDate = new Map(
    gbpDaily(start, end).map((row) => [
      row.date,
      sumDefined([
        row.impressionsMapsDesktop,
        row.impressionsMapsMobile,
        row.impressionsSearchDesktop,
        row.impressionsSearchMobile,
      ]),
    ]),
  );
  const siteByDate = new Map(siteDaily(start, end).map((row) => [row.date, row.sessions]));
  const leadsByDate = new Map<string, number>();
  for (const lead of leadsBetween(start, end)) {
    leadsByDate.set(lead.date, (leadsByDate.get(lead.date) ?? 0) + 1);
  }

  const series = eachDay(start, end).map((date) => ({
    date,
    socialReach: nullable(socialByDate.get(date)),
    gbpImpressions: nullable(gbpByDate.get(date)),
    sessions: nullable(siteByDate.get(date)),
    leads: leadsByDate.get(date) ?? 0,
  }));

  const previousCounts = new Map(
    leadCountsByChannel(previousStart, previousEnd).map((row) => [row.channel, row.count]),
  );
  const channels = leadCountsByChannel(start, end).map((row) => ({
    channel: row.channel,
    count: row.count,
    previous: previousCounts.get(row.channel) ?? 0,
  }));

  const search = searchDaily(start, end);
  const previousSearch = searchDaily(previousStart, previousEnd);
  const searchClicks = search.reduce((acc, row) => acc + row.clicks, 0);
  const searchImpressions = search.reduce((acc, row) => acc + row.impressions, 0);
  const weightedPosition =
    searchImpressions === 0
      ? null
      : search.reduce((acc, row) => acc + row.position * row.impressions, 0) /
        searchImpressions;
  const previousImpressions = previousSearch.reduce((acc, row) => acc + row.impressions, 0);

  return {
    range: { start, end, days },
    previousRange: { start: previousStart, end: previousEnd },
    stages,
    links,
    wonValue: current.wonValue,
    previousWonValue: previous.wonValue,
    series,
    channels,
    search: {
      clicks: search.length === 0 ? null : searchClicks,
      impressions: search.length === 0 ? null : searchImpressions,
      ctr: searchImpressions === 0 ? null : searchClicks / searchImpressions,
      position: weightedPosition,
      previousClicks:
        previousSearch.length === 0
          ? null
          : previousSearch.reduce((acc, row) => acc + row.clicks, 0),
      previousPosition:
        previousImpressions === 0
          ? null
          : previousSearch.reduce((acc, row) => acc + row.position * row.impressions, 0) /
            previousImpressions,
    },
    reviews: {
      count: reviewSummary.count,
      averageRating: reviewSummary.averageRating,
      unreplied: reviewSummary.unreplied,
    },
  };
}

/* ----------------------------------------------------------- observability */

export type Source = "facebook" | "instagram" | "gbp" | "ga4" | "gsc" | "ghl";
export type SyncStatus = "ok" | "partial" | "error" | "skipped";

export type SyncRun = {
  _id: string;
  source: Source;
  startedAt: number;
  finishedAt?: number;
  status: SyncStatus;
  daysRequested?: number;
  rowsWritten?: number;
  missingMetrics?: string[];
  error?: string;
};

const LAST_RUN_AT = msOf(TODAY) - 3_600_000 * 5;

const GBP_ERROR =
  "GBP performance API: 429 RESOURCE_EXHAUSTED — Quota exceeded for quota metric 'Requests' and limit 'Requests per minute' of service 'businessprofileperformance.googleapis.com' (0 QPM allotted to this project). Request a quota increase for the Business Profile APIs on the Google Cloud project behind GOOGLE_REFRESH_TOKEN.";

/** One run per source per morning, for the last few days. */
function runsForDay(offsetDays: number): SyncRun[] {
  const startedAt = LAST_RUN_AT - offsetDays * DAY_MS;
  const stamp = String(offsetDays).padStart(2, "0");
  const gbpFailing = offsetDays <= 5;
  return [
    {
      _id: `run_ghl_${stamp}`,
      source: "ghl",
      startedAt,
      finishedAt: startedAt + 42_000,
      status: "ok",
      daysRequested: 14,
      rowsWritten: span(`rghl${stamp}`, 48, 96),
    },
    {
      _id: `run_gbp_${stamp}`,
      source: "gbp",
      startedAt: startedAt + 3_000,
      finishedAt: startedAt + 9_400,
      ...(gbpFailing
        ? { status: "error" as const, error: GBP_ERROR }
        : { status: "ok" as const, rowsWritten: span(`rgbp${stamp}`, 14, 30) }),
      daysRequested: 14,
    },
    {
      _id: `run_ga4_${stamp}`,
      source: "ga4",
      startedAt: startedAt + 6_000,
      finishedAt: startedAt + 51_000,
      status: "ok",
      daysRequested: 14,
      rowsWritten: span(`rga4${stamp}`, 60, 120),
    },
    {
      _id: `run_gsc_${stamp}`,
      source: "gsc",
      startedAt: startedAt + 6_500,
      finishedAt: startedAt + 48_000,
      status: "ok",
      daysRequested: 14,
      rowsWritten: span(`rgsc${stamp}`, 30, 64),
    },
    {
      _id: `run_facebook_${stamp}`,
      source: "facebook",
      startedAt: startedAt + 9_000,
      finishedAt: startedAt + 63_000,
      status: "ok",
      daysRequested: 14,
      rowsWritten: span(`rfb${stamp}`, 12, 28),
    },
    {
      _id: `run_instagram_${stamp}`,
      source: "instagram",
      startedAt: startedAt + 9_500,
      finishedAt: startedAt + 66_000,
      status: "ok",
      daysRequested: 14,
      rowsWritten: span(`rig${stamp}`, 12, 28),
      // The early-warning system, doing its job: Meta stopped returning this at
      // a Graph API version boundary, and the sync still "succeeded".
      missingMetrics: ["impressions"],
    },
  ];
}

export const recentRuns: SyncRun[] = Array.from({ length: 7 }, (_unused, index) =>
  runsForDay(index),
)
  .flat()
  .sort((a, b) => b.startedAt - a.startedAt);

export const latestRunBySource: SyncRun[] = (
  ["facebook", "instagram", "gbp", "ga4", "gsc", "ghl"] as const
).map(
  (source) =>
    recentRuns.find((run) => run.source === source) as SyncRun,
);

const FRESHNESS_LABEL: Record<Source, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  gbp: "Google Business Profile",
  ga4: "Website analytics",
  gsc: "Search Console",
  ghl: "CRM",
};

export const freshnessReport: readonly {
  source: Source;
  label: string;
  latestDate: string | null;
  daysBehind: number | null;
  stale: boolean;
  configured: boolean;
}[] = (["facebook", "instagram", "gbp", "ga4", "gsc", "ghl"] as const).map((source) => {
  const latestDate =
    source === "gbp" ? GBP_LATEST : source === "gsc" ? GSC_LATEST : YESTERDAY;
  const daysBehind = daysAgo(latestDate);
  return {
    source,
    label: FRESHNESS_LABEL[source],
    latestDate,
    daysBehind,
    // Search Console's three-day lag is documented behaviour, not staleness.
    stale: source === "gbp",
    configured: true,
  };
});

/* ------------------------------------------------------------------ alerts */

export type Alert = {
  _id: string;
  _creationTime: number;
  kind:
    | "sync_error"
    | "credential_missing"
    | "metric_unavailable"
    | "anomaly"
    | "stale_data"
    | "new_review"
    | "lead_drought";
  severity: "info" | "warning" | "critical";
  source?: Source;
  title: string;
  body: string;
  createdAt: number;
  readAt?: number;
  dedupeKey: string;
};

export const initialAlerts: Alert[] = [
  {
    _id: "alert_001",
    _creationTime: LAST_RUN_AT,
    kind: "sync_error",
    severity: "critical",
    source: "gbp",
    title: "Google Business Profile sync is failing",
    body: `The last 5 runs all failed with the same error.\n\n${GBP_ERROR}`,
    createdAt: LAST_RUN_AT,
    dedupeKey: "sync_error:gbp",
  },
  {
    _id: "alert_002",
    _creationTime: LAST_RUN_AT - 400_000,
    kind: "stale_data",
    severity: "warning",
    source: "gbp",
    title: "Google Business Profile data is stale",
    body: `The newest Google Business Profile row is ${GBP_LATEST}, ${String(daysAgo(GBP_LATEST))} days behind. Check the latest run on the Settings page.`,
    createdAt: LAST_RUN_AT - 400_000,
    dedupeKey: "stale:gbp",
  },
  {
    _id: "alert_003",
    _creationTime: msOf(YESTERDAY) + 6 * 3_600_000,
    kind: "metric_unavailable",
    severity: "warning",
    source: "instagram",
    title: "Instagram stopped returning impressions",
    body: "The sync succeeded but Meta did not return `impressions` for Instagram. This is usually a Graph API version boundary retiring the metric — the chart shows a gap rather than a zero, and the Impressions card reads “—”.",
    createdAt: msOf(YESTERDAY) + 6 * 3_600_000,
    dedupeKey: "metric:instagram:impressions",
  },
  {
    _id: "alert_004",
    _creationTime: reviews[0]?.createdAt ?? LAST_RUN_AT,
    kind: "new_review",
    severity: "info",
    source: "gbp",
    title: "2 new Google reviews, neither replied to",
    body: "Denise W. left 5 ★ and Marcus T. left 5 ★. Replying inside a week is the single cheapest thing on this dashboard.",
    createdAt: reviews[0]?.createdAt ?? LAST_RUN_AT,
    dedupeKey: "review:new",
  },
  {
    _id: "alert_005",
    _creationTime: LAST_RUN_AT - 9 * DAY_MS,
    kind: "anomaly",
    severity: "info",
    source: "facebook",
    title: "Facebook reach was flat for two days",
    body: "Meta reported nothing at all on those dates, so the line breaks rather than dropping to zero. It resolved on its own the next morning.",
    createdAt: LAST_RUN_AT - 9 * DAY_MS,
    readAt: LAST_RUN_AT - 8 * DAY_MS,
    dedupeKey: "anomaly:facebook:reach",
  },
  {
    _id: "alert_006",
    _creationTime: LAST_RUN_AT - 21 * DAY_MS,
    kind: "lead_drought",
    severity: "warning",
    source: "ghl",
    title: "No leads for 36 hours",
    body: "The website form went a day and a half without a submission. It cleared the next morning — worth knowing it was the quiet week and not a broken form.",
    createdAt: LAST_RUN_AT - 21 * DAY_MS,
    readAt: LAST_RUN_AT - 20 * DAY_MS,
    dedupeKey: "drought:ghl",
  },
];

/* ---------------------------------------------------------------- identity */

export const me = {
  name: "Example Painting Co.",
  email: "owner@example-painting.com",
};

export const dashboardStatus = {
  hasAnyData: true,
  connected: ["facebook", "instagram", "gbp", "ga4", "gsc", "ghl"],
  missing: [] as string[],
  lastSyncAt: LAST_RUN_AT,
};
