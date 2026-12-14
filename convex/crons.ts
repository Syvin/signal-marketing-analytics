import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

/**
 * The schedule. Times are UTC; the business works in America/New_York, so subtract 4 hours
 * in summer and 5 in winter to read these as local.
 *
 * Three things drove the shape:
 *
 * **The platforms are synced before anyone is awake, the CRM all day.** Meta,
 * Google Business Profile, GA4 and Search Console publish yesterday's numbers
 * once and then stop changing them, so asking more than once a day is pure waste.
 * Leads are different: a contractor checks the phone at lunchtime, and a lead
 * count that is 14 hours stale is the thing that makes someone close the tab and
 * open GoHighLevel instead. So the CRM runs every three hours and the rest run
 * once.
 *
 * **They are staggered, not simultaneous.** Four legs starting at the same minute
 * would contend for the same action concurrency and make one slow API call look
 * like a failure in an unrelated one. Thirty minutes apart costs nothing and
 * keeps each leg's logs readable on its own.
 *
 * **The watchdog runs last, an hour after the last sync.** It holds the schedule
 * rather than participating in it: its entire job is to notice that something
 * above it did not happen, which it cannot do if it runs alongside them.
 */
const crons = cronJobs();

// 05:00 ET — Google Business Profile.
crons.cron("google business profile", "0 9 * * *", internal.profile.sync, {});

// 05:30 ET — GA4 and Search Console.
crons.cron("website", "30 9 * * *", internal.website.sync, {});

// 06:00 ET — Facebook and Instagram.
crons.cron("meta", "0 10 * * *", internal.social.sync, {});

// Every three hours, all day: leads are the number people actually check.
crons.interval("crm", { hours: 3 }, internal.leads.sync, {});

// 08:00 ET — after everything else has had its chance.
crons.cron("freshness watchdog", "0 12 * * *", internal.health.evaluate, {});

export default crons;
