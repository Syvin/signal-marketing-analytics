/**
 * Typed environment access. Every read goes through here, and a missing variable
 * throws a named error that says what the variable is for and how to set it,
 * rather than surfacing as `undefined` deep inside a fetch.
 *
 * The organising idea is that this app has **four independent credentials** and
 * losing one must never cost the other three:
 *
 *   Google OAuth  → Business Profile + GA4 + Search Console   (three legs, one token)
 *   Meta          → Facebook Page + Instagram                 (two legs, one token)
 *   GoHighLevel   → leads + pipeline                          (one leg)
 *
 * So every accessor below is paired with an `isConfigured` check the sync layer
 * calls first, and a leg with no credential records itself as `skipped` rather
 * than failing the run. A dashboard that shows four sources and a clear "Meta is
 * not connected" is useful; one that shows an error page because of one expired
 * token is not.
 */

export class MissingEnvError extends Error {
  readonly variable: string;

  constructor(variable: string, purpose: string) {
    super(
      `Missing Convex environment variable ${variable} (${purpose}). Set it with: npx convex env set ${variable} <value>`,
    );
    this.name = "MissingEnvError";
    this.variable = variable;
  }
}

function required(variable: string, purpose: string): string {
  const value = process.env[variable];
  if (value === undefined || value.trim() === "") {
    throw new MissingEnvError(variable, purpose);
  }
  return value.trim();
}

function optional(variable: string): string | undefined {
  const value = process.env[variable];
  return value === undefined || value.trim() === "" ? undefined : value.trim();
}

function withDefault(variable: string, fallback: string): string {
  return optional(variable) ?? fallback;
}

function optionalNumber(variable: string, fallback: number): number {
  const raw = optional(variable);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(
      `Environment variable ${variable} must be a number, got "${raw}".`,
    );
  }
  return parsed;
}

/* -------------------------------------------------------------------- google */

/**
 * One OAuth client, one refresh token, three APIs. This is the single biggest
 * setup simplification available here: Business Profile, GA4 and Search Console
 * are all Google, so consenting once to all three scopes means one credential to
 * create and one to rotate.
 *
 * Scopes the refresh token must carry:
 *   https://www.googleapis.com/auth/business.manage
 *   https://www.googleapis.com/auth/analytics.readonly
 *   https://www.googleapis.com/auth/webmasters.readonly
 */
export function googleOAuth(): {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
} {
  return {
    clientId: required(
      "GOOGLE_CLIENT_ID",
      "OAuth client for Business Profile, GA4 and Search Console",
    ),
    clientSecret: required("GOOGLE_CLIENT_SECRET", "OAuth client secret"),
    refreshToken: required(
      "GOOGLE_REFRESH_TOKEN",
      "OAuth refresh token carrying business.manage, analytics.readonly and webmasters.readonly",
    ),
  };
}

/**
 * Business Profile identifiers. Set per deployment, so the same code can point
 * at any business without a change.
 */
export function gbpTarget(): { accountName: string; locationName: string } {
  return {
    accountName: required("GBP_ACCOUNT", "Business Profile account, e.g. accounts/123"),
    locationName: required("GBP_LOCATION", "Business Profile location, e.g. locations/456"),
  };
}

/** GA4 numeric property id, e.g. `123456789`. No default — it is site-specific. */
export function ga4PropertyId(): string {
  return required("GA4_PROPERTY_ID", "GA4 property to read traffic from");
}

/**
 * Search Console property. A domain property (`sc-domain:example.com`) covers
 * every subdomain and both schemes; a URL-prefix property does not, which is the
 * usual reason clicks look impossibly low.
 */
export function gscSiteUrl(): string {
  return required("GSC_SITE_URL", "Search Console property, e.g. sc-domain:example.com");
}

/* ---------------------------------------------------------------------- meta */

/**
 * A Page access token, ideally a System User token from Meta Business Manager so
 * it does not expire with a person's session.
 *
 * Permissions it must carry: `pages_read_engagement`, `pages_show_list`,
 * `read_insights`, `instagram_basic`, `instagram_manage_insights`.
 */
export function metaToken(): string {
  return required(
    "META_ACCESS_TOKEN",
    "Meta Page access token with read_insights and instagram_manage_insights",
  );
}

export function metaTargets(): {
  pageId: string;
  instagramUserId: string | undefined;
} {
  const instagramUserId = optional("META_IG_USER_ID");
  return {
    pageId: required("META_PAGE_ID", "Facebook Page id to read insights from"),
    instagramUserId,
  };
}

/**
 * Pinned deliberately. Meta retires metrics at version boundaries, so an app that
 * follows the "latest" alias changes behaviour on Meta's schedule rather than
 * ours; when a version sunsets, bumping this is a one-line, reviewable change.
 */
export function metaApiVersion(): string {
  return withDefault("META_API_VERSION", "v21.0");
}

/* ---------------------------------------------------------------- gohighlevel */

/**
 * A Private Integration token for the sub-account, with `contacts.readonly` and
 * `opportunities.readonly`. Location-scoped, so it cannot read another business.
 */
export function ghl(): { token: string; locationId: string } {
  return {
    token: required(
      "GHL_API_TOKEN",
      "GoHighLevel private integration token with contacts.readonly and opportunities.readonly",
    ),
    locationId: required("GHL_LOCATION_ID", "GoHighLevel sub-account (location) id"),
  };
}

/* -------------------------------------------------------------------- access */

/**
 * Comma-separated sign-in allowlist. Exact email addresses rather than a domain,
 * because the people who should see this dashboard are on gmail.com and a domain
 * allowlist there would let in everyone.
 */
export function allowedEmails(): string[] {
  const raw = optional("ALLOWED_EMAILS");
  if (raw === undefined) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

/* ------------------------------------------------------------------ tuning */

/** How many days each daily sync backfills. Covers a missed run without a manual repair. */
export function syncWindowDays(): number {
  return optionalNumber("SYNC_WINDOW_DAYS", 14);
}

/** How many days of history the first run pulls. Meta caps insights lookback near 2 years. */
export function backfillDays(): number {
  return optionalNumber("BACKFILL_DAYS", 180);
}

/** Present when the integration is configured; callers degrade instead of throwing. */
export function isConfigured(check: () => unknown): boolean {
  try {
    check();
    return true;
  } catch (error) {
    if (error instanceof MissingEnvError) return false;
    throw error;
  }
}
