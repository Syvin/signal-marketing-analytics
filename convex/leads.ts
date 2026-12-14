import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalAction, internalMutation, query } from "./_generated/server";
import { assertSignedIn } from "./access";
import { resolveChannel } from "./lib/attribution";
import { addDays, syncWindow, toIsoDate, today } from "./lib/dates";
import { ghl, isConfigured, syncWindowDays } from "./lib/env";
import {
  fetchContactsSince,
  fetchOpportunities,
  fetchPipelines,
  isBookedStage,
} from "./lib/ghl";
import { defined } from "./lib/optional";
import { opportunityStatus } from "./schema";

/**
 * GoHighLevel — the only source in this app that counts people rather than
 * impressions, and therefore the one every other number is ultimately judged
 * against.
 *
 * Three things happen on each run:
 *
 *  1. **Contacts created since the window start** become `leads` rows, each with
 *     a derived `channel` beside its untouched original `source`.
 *  2. **A daily count per channel** is written to `leadsDaily`, so every chart is
 *     one indexed read rather than a scan of every contact ever created.
 *  3. **The whole opportunity set** is re-read and today's pipeline standing is
 *     snapshotted. GoHighLevel exposes no stage-transition history, so a daily
 *     snapshot is the honest shape of what can be known — and read across days it
 *     still answers whether work is piling up before the estimate.
 */

export const upsertLeads = internalMutation({
  args: {
    leads: v.array(
      v.object({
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
      }),
    ),
    /** The days the caller re-read, so their daily counts can be rebuilt exactly. */
    recountFrom: v.string(),
    recountTo: v.string(),
  },
  returns: v.number(),
  handler: async (ctx, args) => {
    const now = Date.now();

    for (const lead of args.leads) {
      const existing = await ctx.db
        .query("leads")
        .withIndex("by_contact", (q) => q.eq("contactId", lead.contactId))
        .unique();
      if (existing === null) {
        await ctx.db.insert("leads", { ...lead, fetchedAt: now });
      } else {
        await ctx.db.patch(existing._id, { ...lead, fetchedAt: now });
      }
    }

    // Counts are REBUILT from the stored leads for every day in the window, not
    // incremented. Incrementing would double-count on a re-run, and a re-run is
    // the normal case: the sync window overlaps yesterday on purpose so that a
    // missed morning repairs itself.
    const stale = await ctx.db
      .query("leadsDaily")
      .withIndex("by_date", (q) =>
        q.gte("date", args.recountFrom).lte("date", args.recountTo),
      )
      .collect();
    for (const row of stale) await ctx.db.delete(row._id);

    const stored = await ctx.db
      .query("leads")
      .withIndex("by_date", (q) =>
        q.gte("date", args.recountFrom).lte("date", args.recountTo),
      )
      .collect();

    const counts = new Map<string, number>();
    for (const lead of stored) {
      const key = `${lead.date}|${lead.channel}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, count] of counts) {
      const [date, channel] = key.split("|");
      if (date === undefined || channel === undefined) continue;
      await ctx.db.insert("leadsDaily", { date, channel, count, fetchedAt: now });
    }

    return args.leads.length;
  },
});

export const upsertPipeline = internalMutation({
  args: {
    date: v.string(),
    opportunities: v.array(
      v.object({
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
      }),
    ),
    snapshots: v.array(
      v.object({
        pipelineId: v.string(),
        pipelineName: v.string(),
        stageId: v.string(),
        stageName: v.string(),
        stagePosition: v.number(),
        count: v.number(),
        value: v.number(),
      }),
    ),
  },
  returns: v.number(),
  handler: async (ctx, args) => {
    const now = Date.now();

    for (const opportunity of args.opportunities) {
      const existing = await ctx.db
        .query("opportunities")
        .withIndex("by_opportunity", (q) =>
          q.eq("opportunityId", opportunity.opportunityId),
        )
        .unique();
      if (existing === null) {
        await ctx.db.insert("opportunities", { ...opportunity, fetchedAt: now });
      } else {
        await ctx.db.patch(existing._id, { ...opportunity, fetchedAt: now });
      }
    }

    // One snapshot per day, replaced if the sync runs twice.
    const stale = await ctx.db
      .query("pipelineSnapshots")
      .withIndex("by_date", (q) => q.eq("date", args.date))
      .collect();
    for (const row of stale) await ctx.db.delete(row._id);
    for (const snapshot of args.snapshots) {
      await ctx.db.insert("pipelineSnapshots", {
        date: args.date,
        ...snapshot,
        fetchedAt: now,
      });
    }

    return args.opportunities.length;
  },
});

export const sync = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!isConfigured(ghl)) {
      await ctx.runMutation(internal.syncRuns.recordSkipped, {
        source: "ghl",
        reason: "GHL_API_TOKEN is not set.",
      });
      await ctx.runMutation(internal.alerts.raise, {
        kind: "credential_missing",
        severity: "critical",
        source: "ghl",
        title: "The CRM is not connected",
        body: "Leads, the pipeline and won revenue are all missing because GHL_API_TOKEN has not been set. This is the one source the funnel cannot be assembled without. See docs/SETUP.md, step 3.",
        dedupeKey: "credential:ghl",
      });
      return null;
    }

    const { token, locationId } = ghl();
    const days = args.days ?? syncWindowDays();
    const now = Date.now();
    const window = syncWindow(now, days);
    const runId = await ctx.runMutation(internal.syncRuns.start, {
      source: "ghl",
      daysRequested: days,
    });

    try {
      // Contacts are read from the START of the window rather than from the last
      // successful run: a contact edited after creation can change source, and
      // re-reading the window is cheap because the cursor stops at the cutoff.
      const sinceMs = Date.parse(`${window.start}T00:00:00Z`);
      const contacts = await fetchContactsSince(token, locationId, sinceMs);

      const written = await ctx.runMutation(internal.leads.upsertLeads, {
        leads: contacts.map((contact) => ({
          contactId: contact.contactId,
          createdAt: contact.createdAt,
          date: toIsoDate(contact.createdAt),
          channel: resolveChannel({
            source: contact.source,
            medium: contact.medium,
            utmSource: contact.utmSource,
            sessionSource: contact.sessionSource,
          }),
          tags: [...contact.tags],
          ...defined("name", contact.name),
          ...defined("phone", contact.phone),
          ...defined("email", contact.email),
          ...defined("postalCode", contact.postalCode),
          ...defined("source", contact.source),
          ...defined("medium", contact.medium),
          ...defined("utmSource", contact.utmSource),
          ...defined("utmCampaign", contact.utmCampaign),
        })),
        recountFrom: window.start,
        // Through today, not through yesterday: leads that arrived this morning
        // are the single most-looked-at number on the dashboard.
        recountTo: today(now),
      });

      const [pipelines, opportunities] = await Promise.all([
        fetchPipelines(token, locationId),
        fetchOpportunities(token, locationId),
      ]);

      const stageIndex = new Map<
        string,
        { pipelineId: string; pipelineName: string; name: string; position: number }
      >();
      for (const pipeline of pipelines) {
        for (const stage of pipeline.stages) {
          stageIndex.set(stage.id, {
            pipelineId: pipeline.id,
            pipelineName: pipeline.name,
            name: stage.name,
            position: stage.position,
          });
        }
      }

      const enriched = opportunities.map((opportunity) => {
        const stage = stageIndex.get(opportunity.stageId);
        return {
          opportunityId: opportunity.opportunityId,
          pipelineId: opportunity.pipelineId,
          pipelineName: stage?.pipelineName ?? "Unknown pipeline",
          stageId: opportunity.stageId,
          // A stage id with no matching stage means the stage was deleted from
          // the pipeline while opportunities still sat in it. Naming that is more
          // useful than silently dropping the opportunity.
          stageName: stage?.name ?? "Unknown stage",
          status: opportunity.status,
          monetaryValue: opportunity.monetaryValue,
          createdAt: opportunity.createdAt,
          updatedAt: opportunity.updatedAt,
          date: toIsoDate(opportunity.updatedAt),
          ...defined("contactId", opportunity.contactId),
          ...defined("contactName", opportunity.contactName),
        };
      });

      const grouped = new Map<
        string,
        {
          pipelineId: string;
          pipelineName: string;
          stageId: string;
          stageName: string;
          stagePosition: number;
          count: number;
          value: number;
        }
      >();
      for (const opportunity of enriched) {
        // Only open opportunities stand in a stage. A won deal has left the
        // pipeline, and counting it in its final stage would make the funnel look
        // permanently full.
        if (opportunity.status !== "open") continue;
        const stage = stageIndex.get(opportunity.stageId);
        const entry = grouped.get(opportunity.stageId) ?? {
          pipelineId: opportunity.pipelineId,
          pipelineName: opportunity.pipelineName,
          stageId: opportunity.stageId,
          stageName: opportunity.stageName,
          stagePosition: stage?.position ?? 999,
          count: 0,
          value: 0,
        };
        entry.count += 1;
        entry.value += opportunity.monetaryValue;
        grouped.set(opportunity.stageId, entry);
      }

      await ctx.runMutation(internal.leads.upsertPipeline, {
        date: today(now),
        opportunities: enriched,
        snapshots: [...grouped.values()],
      });

      await ctx.runMutation(internal.syncRuns.finish, {
        runId,
        status: "ok",
        rowsWritten: written,
      });
      await ctx.runMutation(internal.alerts.resolve, { dedupeKey: "sync:ghl" });
      await ctx.runMutation(internal.alerts.resolve, { dedupeKey: "credential:ghl" });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await ctx.runMutation(internal.syncRuns.finish, {
        runId,
        status: "error",
        error: message,
      });
      await ctx.runMutation(internal.alerts.raise, {
        kind: "sync_error",
        severity: "critical",
        source: "ghl",
        title: "CRM sync failed",
        body: message.slice(0, 600),
        dedupeKey: "sync:ghl",
      });
    }

    return null;
  },
});

/* --------------------------------------------------------------------- read */

export const dailyByChannel = query({
  args: { start: v.string(), end: v.string() },
  returns: v.array(
    v.object({ date: v.string(), channel: v.string(), count: v.number() }),
  ),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("leadsDaily")
      .withIndex("by_date", (q) => q.gte("date", args.start).lte("date", args.end))
      .collect();
    return rows.map((row) => ({
      date: row.date,
      channel: row.channel,
      count: row.count,
    }));
  },
});

export const recent = query({
  args: { limit: v.optional(v.number()) },
  returns: v.array(
    v.object({
      _id: v.id("leads"),
      contactId: v.string(),
      createdAt: v.number(),
      date: v.string(),
      name: v.optional(v.string()),
      phone: v.optional(v.string()),
      email: v.optional(v.string()),
      postalCode: v.optional(v.string()),
      source: v.optional(v.string()),
      channel: v.string(),
      tags: v.array(v.string()),
    }),
  ),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const rows = await ctx.db
      .query("leads")
      .withIndex("by_created")
      .order("desc")
      .take(Math.min(args.limit ?? 100, 500));
    return rows.map((row) => ({
      _id: row._id,
      contactId: row.contactId,
      createdAt: row.createdAt,
      date: row.date,
      channel: row.channel,
      tags: row.tags,
      ...defined("name", row.name),
      ...defined("phone", row.phone),
      ...defined("email", row.email),
      ...defined("postalCode", row.postalCode),
      ...defined("source", row.source),
    }));
  },
});

export const pipeline = query({
  args: {},
  returns: v.array(
    v.object({
      pipelineId: v.string(),
      pipelineName: v.string(),
      stageId: v.string(),
      stageName: v.string(),
      stagePosition: v.number(),
      count: v.number(),
      value: v.number(),
      booked: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    await assertSignedIn(ctx);
    const latest = await ctx.db
      .query("pipelineSnapshots")
      .withIndex("by_date")
      .order("desc")
      .first();
    if (latest === null) return [];

    const rows = await ctx.db
      .query("pipelineSnapshots")
      .withIndex("by_date", (q) => q.eq("date", latest.date))
      .collect();

    return rows
      .sort(
        (a, b) =>
          a.pipelineName.localeCompare(b.pipelineName) ||
          a.stagePosition - b.stagePosition,
      )
      .map((row) => ({
        pipelineId: row.pipelineId,
        pipelineName: row.pipelineName,
        stageId: row.stageId,
        stageName: row.stageName,
        stagePosition: row.stagePosition,
        count: row.count,
        value: row.value,
        booked: isBookedStage(row.stageName),
      }));
  },
});

/** Won and booked counts over a window, for the bottom of the funnel. */
export const outcomes = query({
  args: { start: v.string(), end: v.string() },
  returns: v.object({
    won: v.number(),
    wonValue: v.number(),
    lost: v.number(),
    booked: v.number(),
  }),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);

    const won = await ctx.db
      .query("opportunities")
      .withIndex("by_status_date", (q) =>
        q.eq("status", "won").gte("date", args.start).lte("date", args.end),
      )
      .collect();
    const lost = await ctx.db
      .query("opportunities")
      .withIndex("by_status_date", (q) =>
        q.eq("status", "lost").gte("date", args.start).lte("date", args.end),
      )
      .collect();

    // "Booked" counts opportunities that have REACHED a booked stage in the
    // window, which includes the ones that went on to be won. Otherwise winning a
    // job would remove it from the stage above it and the funnel would invert.
    const open = await ctx.db
      .query("opportunities")
      .withIndex("by_status_date", (q) =>
        q.eq("status", "open").gte("date", args.start).lte("date", args.end),
      )
      .collect();
    const bookedOpen = open.filter((row) => isBookedStage(row.stageName)).length;

    return {
      won: won.length,
      wonValue: won.reduce((acc, row) => acc + row.monetaryValue, 0),
      lost: lost.length,
      booked: bookedOpen + won.length,
    };
  },
});

/** Daily lead totals, padded so a zero day is a zero and not a gap. */
export const dailyTotals = query({
  args: { days: v.number() },
  returns: v.array(v.object({ date: v.string(), value: v.number() })),
  handler: async (ctx, args) => {
    await assertSignedIn(ctx);
    const end = today(Date.now());
    const start = addDays(end, -(Math.max(args.days, 1) - 1));
    const rows = await ctx.db
      .query("leadsDaily")
      .withIndex("by_date", (q) => q.gte("date", start).lte("date", end))
      .collect();

    const totals = new Map<string, number>();
    for (const row of rows) {
      totals.set(row.date, (totals.get(row.date) ?? 0) + row.count);
    }
    const out: { date: string; value: number }[] = [];
    for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
      out.push({ date: cursor, value: totals.get(cursor) ?? 0 });
    }
    return out;
  },
});
