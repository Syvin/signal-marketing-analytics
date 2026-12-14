# Signal

Marketing analytics for a local home-services business — Facebook, Instagram,
Google Business Profile, the website and the CRM, assembled into one funnel.

Built for a real painting contractor and published here with the client's
names, account IDs and data removed. The demo (`npm run preview:mock`) runs on
generated data.

**Stack:** TypeScript · React 19 · Vite · shadcn/ui · Convex (database, cron
jobs, auth) · Zod · Vitest

```bash
npm install
npm run dev            # Convex + Vite together — http://localhost:5173
npm run preview:mock   # the UI on mock data, no accounts needed
npm run verify         # typecheck + lint + tests
```

![Signal overview on sample data](docs/overview.png)

Connecting real accounts: **[docs/SETUP.md](docs/SETUP.md)**.

---

## What it answers

One question, in one look: **is work coming in, and from where.**

```
Reach          social reach + profile impressions        Meta · Business Profile
  ↓
Interest       sessions, with profile actions beside     GA4 · Search Console · GBP
  ↓
Leads          contacts created, by channel              GoHighLevel
  ↓
Booked         opportunities at estimate or booked call  GoHighLevel
  ↓
Won            opportunities won, and their value        GoHighLevel
```

### The funnel does not pretend the bands are subsets

This is the central design decision and it is worth stating plainly, because the
obvious alternative is wrong.

A tapering funnel shape asserts that everyone in a band is also in the band above
it. Here that would be a lie. Facebook counts accounts that scrolled past; Google
counts search results; GA4 counts browser sessions; the CRM counts phone numbers.
The same customer can appear in all four, in three, or only at the bottom because
they saw a van in the street — and **nothing in the available data can
deduplicate them.**

So:

- The stages are equal-width cards, not a taper.
- A stage whose components come from systems that can double-count is marked
  **overlapping**, and says so on hover.
- The ratio between two stages is called an **indicator** where it crosses a
  system boundary, and a **conversion** only where both sides come from the CRM
  and count the same entities. `leads → booked → won` are real conversion rates.
  `reach → interest` is not, and a reader who treats it as one will draw a
  completely wrong conclusion.

`convex/lib/funnel.ts` holds this logic and refuses to compute a deduplicated
total anywhere.

### A missing metric is not a zero

Every optional metric is `number | undefined` from the API boundary all the way
to the chart. A source that never reported renders as `—` and "not connected"; a
source that reported nothing renders as `0`. The chart breaks its line at a gap
rather than bridging it.

This matters more than it sounds. Meta retires page metrics between Graph API
versions, and a schema that stores `0` for "Meta stopped returning this" produces
a chart that reads as a collapse in reach. The Settings page names the refused
metrics explicitly, which turns a deprecation into a notification today rather
than a flat line noticed in six weeks.

---

## Architecture

```
React SPA (Vite + React 19 + shadcn/ui)
        │  useQuery / useAction — live, no polling
        ▼
Convex deployment
  ├─ crons.ts   05:00 profile · 05:30 website · 06:00 meta (ET)
  │             CRM every 3 hours · watchdog 08:00
  ├─ actions    typed fetch + zod at every external boundary
  └─ tables     socialDaily, socialPosts, gbpDaily, gbpReviews, siteDaily,
                siteChannelDaily, sitePages, searchDaily, searchTerms,
                leads, leadsDaily, pipelineSnapshots, opportunities,
                syncRuns, alerts, + Convex Auth tables
        │
        ▼
Meta Graph · GBP Performance + My Business v4 · GA4 Data · Search Console · GoHighLevel
```

The browser never holds a Meta, Google or GoHighLevel credential. Every external
call runs in a Convex action with secrets in Convex env vars.

**Trust boundary.** Crons call `internal*` functions, unreachable from a browser.
Anything a user can trigger is a public function whose first line asserts a
signed-in identity. The split is structural rather than a check someone can forget
to write.

**Visibility** is a flat allowlist of exact email addresses, not a domain — the
audience is on gmail.com, where a domain allowlist would admit everyone. An empty
`ALLOWED_EMAILS` rejects everyone, because the failure mode of the alternative is
a public dashboard of a real business's revenue.

### Every leg fails alone

Four credentials, five sources, and losing one must never cost the others. Each
sync checks `isConfigured` first and records itself as `skipped` rather than
failing; each writes its own `syncRuns` row. A Facebook Page that reports fine
while Instagram's permissions lapse reads as exactly that, not as "Meta is
broken". Reviews are fetched inside their own try/catch within the Business
Profile sync, because they read an older API generation on Google's deprecation
track and must not take down the daily metrics that already succeeded two lines
earlier.

### The watchdog is not part of the pipeline

`convex/health.ts` runs an hour after everything else and inspects the **data**,
not the machinery. Every other check in this app is performed by the thing it is
checking, and a sync that never ran cannot report that it never ran — a dead cron,
a paused deployment, a credential revoked at the provider all look identical from
inside the pipeline. Freshness is measured against the newest row each source
actually wrote, so a sync that completes cleanly while the API returns nothing is
caught here and nowhere else.

Alerts deduplicate on a key and resolve themselves when the condition clears. A
credential that expired on the 3rd is one problem, not one per morning.

---

## What is deliberately absent

Listed so nobody mistakes them for oversights.

- **No cost per lead or ROAS.** Ad spend is not among the sources read, so any
  cost figure would be hand-typed and would silently go stale. A permanently blank
  tile reads as a broken integration, which is worse than no tile. Add the Meta
  Ads Insights leg first, then the number can be computed rather than claimed.
- **No pipeline history.** GoHighLevel exposes no stage-transition events, so
  "how long has this sat in Estimate Scheduled" cannot be answered honestly. The
  app stores a daily snapshot, which still answers "is work piling up before the
  estimate?" when read across days.
- **No cross-platform deduplication.** See the funnel note above.
- **No AI insights.** Nothing generates them and no empty table pretends to.
- **No legend component.** Every chart is single-series by design, so there is
  nothing to label; the chart title names the series.

---

## Design

Dark-only, expressed entirely through shadcn's CSS-variable tokens in
`src/index.css`, so a light theme later is a token block rather than component
work.

The categorical series palette is validated, not eyeballed. Against the `--card`
surface `#14171d` it passes the lightness band, chroma floor, adjacent-pair
colour-vision-deficiency separation (worst adjacent pair ΔE 8.4 protan), the
normal-vision floor (ΔE 19.3) and 3:1 contrast. Status colours (`health-*`,
`severity-*`) are **reserved** — they never appear as a chart series, and every
status badge ships an icon and a word alongside the colour, because red against
green is not separable for a large share of readers.

**One axis, always.** Reach runs to five figures, sessions to three and leads to
two. A single chart with three lines would need a second y-scale, which fabricates
a correlation that is not in the data. Three stacked charts sharing an x-range say
the same thing honestly, and the eye compares the shapes — which is the actual
question.

Time ranges are 7 / 28 / 90 days. **28 rather than 30** is load-bearing: a 30-day
window contains an uneven number of weekends, and for a business whose leads spike
at weekends that alone moves the period-over-period figure more than most real
changes.

---

## Layout

```
convex/
  schema.ts      every table type; the contract the rest compiles against
  crons.ts       the daily pipeline
  social.ts      Facebook + Instagram sync and reads
  profile.ts     Google Business Profile + reviews
  website.ts     GA4 + Search Console
  leads.ts       GoHighLevel contacts, opportunities, pipeline snapshots
  dashboard.ts   the overview — the only place that reads every table at once
  health.ts      the freshness watchdog and lead-drought detector
  alerts.ts      raise / resolve, deduplicated
  syncRuns.ts    the audit trail behind the Settings page
  sync.ts        the manual trigger and first-run backfill
  access.ts      the trust boundary, in one function
  lib/           pure logic and typed API clients (unit-tested)
src/
  pages/         one file per route
  components/    widgets on shadcn/ui
tests/           106 vitest units
```

### The pure logic is pure on purpose

`convex/lib/` holds clock-free, IO-free functions — date arithmetic, deltas,
attribution mapping, funnel assembly, anomaly detection — so boundary behaviour is
testable on any day of the year rather than only reproducible on the day it
breaks. `nowMs` is injected everywhere rather than read inside.

Two bugs the tests caught while this was being written, both of which would have
been invisible in production:

- **GoHighLevel's placeholder session sources leaked through as channel names.**
  A contact whose only attribution was `utmSessionSource: "Third Party"` produced
  a chart bar called "Third Party" that looked like a real source and was actually
  the absence of one.
- **Meta's `end_time` is the end of the period it describes.** The bucket stamped
  `2026-09-02` is Monday the 1st. Storing it under the label would have put every
  Meta number in this app exactly 24 hours out of step with Meta's own reporting.

---

## Useful commands

```bash
npm run dev          # both halves
npm run dev:backend  # convex dev alone
npm run verify       # typecheck + lint + test — must pass before any deploy
npm run build        # production bundle
npx convex env set NAME value
npx convex dashboard # logs, data, cron history
```
