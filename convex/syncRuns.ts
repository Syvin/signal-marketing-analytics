import { v } from "convex/values";

import { internalMutation, query } from "./_generated/server";
import { assertSignedIn } from "./access";
import { source, syncStatus } from "./schema";

/**
 * The audit trail, and the reason the Settings page is the second most useful
 * screen in the app.
 *
 * A chart that flattens tells you nothing about why. These rows are what
 * distinguish "reach genuinely fell" from "the Meta token expired on the 4th" —
 * two states that look identical on every other screen and could not need more
 * different responses.
 */

export const start = internalMutation({
  args: { source, daysRequested: v.optional(v.number()) },
  returns: v.id("syncRuns"),
  handler: async (ctx, args) => {
    return await ctx.db.insert("syncRuns", {
      source: args.source,
      startedAt: Date.now(),
      status: "ok",
      ...(args.daysRequested !== undefined
        ? { daysRequested: args.daysRequested }
        : {}),
    });
  },
});

export const finish = internalMutation({
  args: {
    runId: v.id("syncRuns"),
    status: syncStatus,
    rowsWritten: v.optional(v.number()),
    missingMetrics: v.optional(v.array(v.string())),
    error: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.patch(args.runId, {
      finishedAt: Date.now(),
      status: args.status,
      ...(args.rowsWritten !== undefined
        ? { rowsWritten: args.rowsWritten }
        : {}),
      ...(args.missingMetrics !== undefined && args.missingMetrics.length > 0
        ? { missingMetrics: args.missingMetrics }
        : {}),
      // Truncated: an HTML error page from Google can run to kilobytes, and the
      // first 1,000 characters always contain the part a human needs.
      ...(args.error !== undefined ? { error: args.error.slice(0, 1000) } : {}),
    });
    return null;
  },
});

/**
 * Records a leg that never started because its credential is not configured.
 *
 * Written as a row rather than left silent: "Meta has never been connected" and
 * "Meta broke this morning" are both answered by this table, and an empty table
 * would answer neither.
 */
export const recordSkipped = internalMutation({
  args: { source, reason: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("syncRuns", {
      source: args.source,
      startedAt: now,
      finishedAt: now,
      status: "skipped",
      error: args.reason,
    });
    return null;
  },
});

const runShape = v.object({
  _id: v.id("syncRuns"),
  source,
  startedAt: v.number(),
  finishedAt: v.optional(v.number()),
  status: syncStatus,
  daysRequested: v.optional(v.number()),
  rowsWritten: v.optional(v.number()),
  missingMetrics: v.optional(v.array(v.string())),
  error: v.optional(v.string()),
});

/** The latest run per source — what Settings renders as the connection list. */
export const latestBySource = query({
  args: {},
  returns: v.array(runShape),
  handler: async (ctx) => {
    await assertSignedIn(ctx);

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
      const latest = await ctx.db
        .query("syncRuns")
        .withIndex("by_source_started", (q) => q.eq("source", name))
        .order("desc")
        .first();
      // A source that has never run at all is absent rather than a row of
      // dashes — the empty state on this page says what to do about it.
      if (latest !== null) out.push(stripCreationTime(latest));
    }

    return out;
  },
});

export const recent = query({
  args: { limit: v.optional(v.number()) },
  returns: v.array(runShape),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("syncRuns")
      .withIndex("by_started")
      .order("desc")
      .take(Math.min(args.limit ?? 50, 200));
    return rows.map(stripCreationTime);
  },
});

/** `runShape` does not declare `_creationTime`, so it must not be returned. */
function stripCreationTime<T extends { _creationTime: number }>(
  row: T,
): Omit<T, "_creationTime"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- rest-destructure is the idiom for omitting keys
  const { _creationTime, ...rest } = row;
  return rest;
}
