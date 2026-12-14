/**
 * Stands in for `@convex/_generated/api` in the preview build.
 *
 * The real generated `api` is `anyApi` — a Proxy whose leaves are opaque
 * function references with no property a mock can key off. Rather than reverse
 * engineer them, the preview swaps the whole module for this one: every leaf is
 * the plain string `"module.function"`, which is what `mockConvex`'s `useQuery`
 * looks up. `src/` is untouched — it still writes `api.dashboard.overview`.
 */

function module_<K extends string>(name: string, fns: readonly K[]): Record<K, string> {
  return Object.fromEntries(fns.map((fn) => [fn, `${name}.${fn}`])) as Record<K, string>;
}

export const api = {
  access: module_("access", ["me"]),
  alerts: module_("alerts", ["list", "unreadCount", "dismiss", "dismissAll"]),
  dashboard: module_("dashboard", ["overview", "status"]),
  health: module_("health", ["freshnessReport"]),
  leads: module_("leads", [
    "dailyByChannel",
    "dailyTotals",
    "outcomes",
    "pipeline",
    "recent",
  ]),
  profile: module_("profile", ["daily", "recentReviews", "reviewSummary"]),
  social: module_("social", ["daily", "topPosts"]),
  sync: module_("sync", ["now"]),
  syncRuns: module_("syncRuns", ["latestBySource", "recent"]),
  website: module_("website", [
    "channels",
    "landingPages",
    "searchDaily",
    "searchTerms",
    "siteDaily",
  ]),
} as const;

/** Nothing in `src/` reaches for `internal`, but the real module exports it. */
export const internal = api;
export const components = {};
