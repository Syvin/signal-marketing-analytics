import { v } from "convex/values";

import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { backfillDays } from "./lib/env";

/**
 * The manual trigger behind the "Sync now" button, and the one used for the
 * first-run backfill.
 *
 * This is the only public entry point into the pipeline, and it is a thin one:
 * it checks the caller is signed in, then schedules the same internal actions the
 * crons run. Nothing about the sync logic is duplicated here, so a manual run and
 * a 5am run cannot drift apart — which is exactly the bug you want to avoid when
 * the manual run is how you debug the scheduled one.
 *
 * The legs are **scheduled rather than awaited**. A full backfill pulls 180 days
 * from five APIs and will outlive any reasonable request; scheduling means the
 * button returns immediately and the Settings page watches `syncRuns` fill in,
 * instead of a spinner that times out halfway through and leaves the caller
 * unsure whether it worked.
 */

export const now = action({
  args: {
    /** Omit for the normal window; pass `true` to pull the full history. */
    backfill: v.optional(v.boolean()),
    days: v.optional(v.number()),
  },
  returns: v.object({ scheduled: v.array(v.string()) }),
  handler: async (ctx, args) => {
    // Actions have no `ctx.db`, so the shared `assertSignedIn` helper does not
    // apply here; the identity check is the same one, read straight off `ctx.auth`.
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) throw new Error("Not signed in.");

    const days = args.backfill === true ? backfillDays() : args.days;
    const payload = days === undefined ? {} : { days };

    // Staggered by a few seconds for the same reason the crons are staggered:
    // four actions starting in the same tick contend, and the logs interleave
    // into something nobody can read.
    await ctx.scheduler.runAfter(0, internal.leads.sync, payload);
    await ctx.scheduler.runAfter(3_000, internal.profile.sync, payload);
    await ctx.scheduler.runAfter(6_000, internal.website.sync, payload);
    await ctx.scheduler.runAfter(9_000, internal.social.sync, payload);
    // Long enough after the rest to be evaluating finished runs rather than
    // racing them, and harmless if a slow leg is still going: it reads data, and
    // a leg that has not written yet simply is not stale yet either.
    await ctx.scheduler.runAfter(180_000, internal.health.evaluate, {});

    return { scheduled: ["crm", "google business profile", "website", "meta"] };
  },
});
