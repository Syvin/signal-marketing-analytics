import { v } from "convex/values";

import { internalMutation, mutation, query } from "./_generated/server";
import { assertSignedIn } from "./access";
import { alertKind, severity, source } from "./schema";

/**
 * Alerts, with one rule that decides whether anyone ever reads them: **an alert
 * that is already open is not raised again.**
 *
 * A credential that expired on the 3rd is one problem, not one problem per
 * morning. Without `dedupeKey` a broken Meta token produces thirty identical
 * rows in a month and the list stops being scanned — which means the one alert
 * that mattered is missed. So `raise` updates the existing unread alert in place
 * rather than inserting beside it, and only a *resolved* alert can recur.
 */

export const raise = internalMutation({
  args: {
    kind: alertKind,
    severity,
    source: v.optional(source),
    title: v.string(),
    body: v.string(),
    dedupeKey: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("alerts")
      .withIndex("by_dedupe", (q) => q.eq("dedupeKey", args.dedupeKey))
      .order("desc")
      .first();

    // Still open: refresh the wording and the timestamp, do not stack a duplicate.
    if (existing !== null && existing.readAt === undefined) {
      await ctx.db.patch(existing._id, {
        severity: args.severity,
        title: args.title,
        body: args.body,
        createdAt: Date.now(),
      });
      return null;
    }

    await ctx.db.insert("alerts", {
      kind: args.kind,
      severity: args.severity,
      ...(args.source !== undefined ? { source: args.source } : {}),
      title: args.title,
      body: args.body,
      createdAt: Date.now(),
      dedupeKey: args.dedupeKey,
    });
    return null;
  },
});

/**
 * Closes an alert when the condition behind it has cleared — a sync that
 * succeeds resolves its own failure alert. Without this, "dismiss" would be the
 * only way out and every alert would be a chore rather than information.
 */
export const resolve = internalMutation({
  args: { dedupeKey: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const open = await ctx.db
      .query("alerts")
      .withIndex("by_dedupe", (q) => q.eq("dedupeKey", args.dedupeKey))
      .order("desc")
      .first();
    if (open !== null && open.readAt === undefined) {
      await ctx.db.patch(open._id, { readAt: Date.now() });
    }
    return null;
  },
});

const alertShape = v.object({
  _id: v.id("alerts"),
  _creationTime: v.number(),
  kind: alertKind,
  severity,
  source: v.optional(source),
  title: v.string(),
  body: v.string(),
  createdAt: v.number(),
  readAt: v.optional(v.number()),
  dedupeKey: v.string(),
});

export const list = query({
  args: { includeRead: v.optional(v.boolean()), limit: v.optional(v.number()) },
  returns: v.array(alertShape),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("alerts")
      .withIndex("by_created")
      .order("desc")
      .take(Math.min(args.limit ?? 100, 300));
    return args.includeRead === true
      ? rows
      : rows.filter((row) => row.readAt === undefined);
  },
});

export const unreadCount = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    await assertSignedIn(ctx);
    const open = await ctx.db
      .query("alerts")
      .withIndex("by_unread", (q) => q.eq("readAt", undefined))
      .take(100);
    return open.length;
  },
});

export const dismiss = mutation({
  args: { alertId: v.id("alerts") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const alert = await ctx.db.get(args.alertId);
    if (alert !== null && alert.readAt === undefined) {
      await ctx.db.patch(args.alertId, { readAt: Date.now() });
    }
    return null;
  },
});

export const dismissAll = mutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    await assertSignedIn(ctx);
    const open = await ctx.db
      .query("alerts")
      .withIndex("by_unread", (q) => q.eq("readAt", undefined))
      .take(300);
    const now = Date.now();
    for (const alert of open) {
      await ctx.db.patch(alert._id, { readAt: now });
    }
    return open.length;
  },
});
