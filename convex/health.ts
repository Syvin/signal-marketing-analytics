import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalMutation, query, type QueryCtx } from "./_generated/server";
import { assertSignedIn } from "./access";
import { detectLeadDrought, freshness } from "./lib/anomalies";
import { addDays, today } from "./lib/dates";
import { source } from "./schema";

/**
 * The watchdog — the only job here that is not part of the pipeline.
 *
 * It exists because every other check in this app is performed by the thing it is
 * checking, and a sync that never ran cannot report that it never ran. A dead
 * cron, a paused deployment, a credential revoked at the provider: all three look
 * identical from inside the pipeline, which is to say invisible. This runs after
 * everything else and inspects the *data*, not the machinery.
 *
 * Freshness is measured against the newest row each source actually wrote, not
 * against whether its sync reported success. A sync that completes cleanly while
 * the upstream API returns an empty set is precisely the failure that this
 * catches and nothing else does.
 */

/**
 * How many days behind each source is allowed to be before it is called stale.
 * Search Console gets a wider tolerance because it publishes on a three-day lag
 * by design, and flagging that every morning would be crying wolf about a
 * documented behaviour.
 */
const TOLERANCE_DAYS: Record<string, number> = {
  facebook: 2,
  instagram: 2,
  gbp: 3,
  ga4: 2,
  gsc: 5,
  ghl: 1,
};

const LABEL: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  gbp: "Google Business Profile",
  ga4: "Website analytics",
  gsc: "Search Console",
  ghl: "CRM",
};

export const evaluate = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const expected = addDays(today(Date.now()), -1);

    for (const [name, tolerance] of Object.entries(TOLERANCE_DAYS)) {
      // A source that was never configured is not stale — it is absent, and the
      // credential alert already says so. Raising a second alert for the same
      // fact is how an alert list stops being read.
      const latestRun = await ctx.db
        .query("syncRuns")
        .withIndex("by_source_started", (q) =>
          q.eq(
            "source",
            name as "facebook" | "instagram" | "gbp" | "ga4" | "gsc" | "ghl",
          ),
        )
        .order("desc")
        .first();
      if (latestRun === null || latestRun.status === "skipped") continue;

      const latestDate = await latestDateFor(ctx, name);
      const state = freshness(latestDate, expected, tolerance);

      if (!state.stale) {
        await ctx.runMutation(internal.alerts.resolve, {
          dedupeKey: `stale:${name}`,
        });
        continue;
      }

      await ctx.runMutation(internal.alerts.raise, {
        kind: "stale_data",
        severity:
          state.daysBehind !== null && state.daysBehind > tolerance * 3
            ? "critical"
            : "warning",
        source: name as
          "facebook" | "instagram" | "gbp" | "ga4" | "gsc" | "ghl",
        title: `${LABEL[name] ?? name} data is stale`,
        body:
          state.latestDate === null
            ? `${LABEL[name] ?? name} has a sync history but has never written a row. The sync is reporting success while the API returns nothing — check the account has data for this period, and that the credential points at the right property.`
            : `The newest ${LABEL[name] ?? name} row is ${state.latestDate}, ${String(state.daysBehind)} days behind. Check the latest run on the Settings page.`,
        dedupeKey: `stale:${name}`,
      });
    }

    /* ------------------------------------------------------------ drought */

    const end = today(Date.now());
    const start = addDays(end, -34);
    const leadRows = await ctx.db
      .query("leadsDaily")
      .withIndex("by_date", (q) => q.gte("date", start).lte("date", end))
      .collect();

    const totals = new Map<string, number>();
    for (const row of leadRows) {
      totals.set(row.date, (totals.get(row.date) ?? 0) + row.count);
    }
    const series: { date: string; value: number }[] = [];
    for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
      series.push({ date: cursor, value: totals.get(cursor) ?? 0 });
    }

    const drought = detectLeadDrought(series);
    if (drought === null) {
      await ctx.runMutation(internal.alerts.resolve, {
        dedupeKey: "drought:leads",
      });
    } else {
      await ctx.runMutation(internal.alerts.raise, {
        kind: "lead_drought",
        severity: "warning",
        source: "ghl",
        title: `No leads for ${String(drought.days)} days`,
        body: `Nothing has come into the CRM since ${drought.since}. This business normally sees about ${drought.usualDailyMean.toFixed(1)} a day. Worth checking the forms still submit and the Facebook lead form is still connected before assuming demand dropped.`,
        dedupeKey: "drought:leads",
      });
    }

    return null;
  },
});

/**
 * The newest date each source has written. One branch per table because the
 * tables genuinely differ — a single generic helper here would need a cast that
 * defeats the point of the schema.
 */
async function latestDateFor(
  ctx: QueryCtx,
  name: string,
): Promise<string | null> {
  switch (name) {
    case "facebook":
    case "instagram": {
      const row = await ctx.db
        .query("socialDaily")
        .withIndex("by_platform_date", (q) =>
          q.eq("platform", name === "facebook" ? "facebook" : "instagram"),
        )
        .order("desc")
        .first();
      return row?.date ?? null;
    }
    case "gbp": {
      const row = await ctx.db
        .query("gbpDaily")
        .withIndex("by_date")
        .order("desc")
        .first();
      return row?.date ?? null;
    }
    case "ga4": {
      const row = await ctx.db
        .query("siteDaily")
        .withIndex("by_date")
        .order("desc")
        .first();
      return row?.date ?? null;
    }
    case "gsc": {
      const row = await ctx.db
        .query("searchDaily")
        .withIndex("by_date")
        .order("desc")
        .first();
      return row?.date ?? null;
    }
    case "ghl": {
      const row = await ctx.db
        .query("leadsDaily")
        .withIndex("by_date")
        .order("desc")
        .first();
      return row?.date ?? null;
    }
    default:
      return null;
  }
}

/* --------------------------------------------------------------------- read */

export const freshnessReport = query({
  args: {},
  returns: v.array(
    v.object({
      source,
      label: v.string(),
      latestDate: v.union(v.string(), v.null()),
      daysBehind: v.union(v.number(), v.null()),
      stale: v.boolean(),
      configured: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    await assertSignedIn(ctx);
    const expected = addDays(today(Date.now()), -1);
    const sources = [
      "facebook",
      "instagram",
      "gbp",
      "ga4",
      "gsc",
      "ghl",
    ] as const;

    const out = [];
    for (const name of sources) {
      const latestRun = await ctx.db
        .query("syncRuns")
        .withIndex("by_source_started", (q) => q.eq("source", name))
        .order("desc")
        .first();
      const configured = latestRun !== null && latestRun.status !== "skipped";
      const latestDate = await latestDateFor(ctx, name);
      const state = freshness(latestDate, expected, TOLERANCE_DAYS[name] ?? 2);
      out.push({
        source: name,
        label: LABEL[name] ?? name,
        latestDate: state.latestDate,
        daysBehind: state.daysBehind,
        stale: configured && state.stale,
        configured,
      });
    }
    return out;
  },
});
