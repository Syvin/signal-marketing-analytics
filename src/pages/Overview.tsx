import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "convex/react";
import { MousePointerClick, Search, Star, Wallet } from "lucide-react";

import { api } from "@convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { EmptyState } from "@/components/EmptyState";
import { FunnelBoard } from "@/components/FunnelBoard";
import { RangePicker } from "@/components/RangePicker";
import { ChannelBars } from "@/components/charts/ChannelBars";
import { MetricTrend } from "@/components/charts/MetricTrend";
import {
  formatCompact,
  formatDayLabel,
  formatNumber,
  formatPosition,
  formatRatio,
} from "@/lib/format";

/**
 * The screen this app exists for.
 *
 * It answers one question in one look — is work coming in, and from where — and
 * the layout is the argument: the funnel across the top, the three shapes that
 * feed it underneath, and the channel split beside them.
 *
 * The three trend charts are deliberately three charts and not one. Reach runs to
 * five figures, sessions to three and leads to two; one chart would need a second
 * y-axis, which fabricates a correlation that is not in the data. Stacked and
 * sharing an x-range, the eye compares the shapes, which is the real question.
 */

const CURRENCY = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function Overview() {
  const [days, setDays] = useState(28);
  const status = useQuery(api.dashboard.status, {});
  const data = useQuery(api.dashboard.overview, { days });

  if (status !== undefined && !status.hasAnyData) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Nothing has synced yet"
          description="Signal reads five sources. None of them has written a row, which almost always means the credentials are not set."
        />
        <EmptyState
          icon={MousePointerClick}
          title="Connect the sources"
          description={
            status.missing.length === 0
              ? "The credentials look set, so the first sync may still be running. Give it a minute, then check the Settings page."
              : `Waiting on: ${status.missing.join(", ")}. The Settings page lists what each one needs, and docs/SETUP.md walks through all three credential flows.`
          }
        />
        <div className="flex justify-center">
          <Button asChild>
            <Link to="/settings">Open Settings</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (data === undefined) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const wonDelta =
    data.previousWonValue === 0
      ? undefined
      : ((data.wonValue - data.previousWonValue) / data.previousWonValue) * 100;

  const searchClickDelta =
    data.search.clicks !== null &&
    data.search.previousClicks !== null &&
    data.search.previousClicks !== 0
      ? ((data.search.clicks - data.search.previousClicks) / data.search.previousClicks) * 100
      : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description={`${formatDayLabel(data.range.start)} – ${formatDayLabel(data.range.end)}, against the ${String(days)} days before it.`}
        actions={<RangePicker value={days} onChange={setDays} />}
      />

      <FunnelBoard stages={data.stages} links={data.links} />

      <div className="grid gap-4 lg:grid-cols-3">
        <StatCard
          label="Won work"
          value={CURRENCY.format(data.wonValue)}
          definition="Total value of opportunities marked won in the CRM during this period. It is the value recorded on the opportunity, not invoiced revenue."
          icon={Wallet}
          {...(wonDelta === undefined ? {} : { deltaPercent: wonDelta })}
          footer={`vs ${CURRENCY.format(data.previousWonValue)} in the previous ${String(days)} days`}
        />
        <StatCard
          label="Search clicks"
          value={data.search.clicks === null ? "—" : formatNumber(data.search.clicks)}
          definition="Clicks from Google search results to the website, per Search Console. Search Console finalises data about three days late, so this window ends earlier than the others."
          icon={Search}
          {...(searchClickDelta === undefined ? {} : { deltaPercent: searchClickDelta })}
          footer={
            data.search.ctr === null
              ? "Search Console not connected"
              : `${formatRatio(data.search.ctr)} of ${formatCompact(data.search.impressions ?? 0)} impressions · avg position ${formatPosition(data.search.position ?? 0)}`
          }
        />
        <StatCard
          label="Google reviews"
          value={
            data.reviews.averageRating === null
              ? "—"
              : `${data.reviews.averageRating.toFixed(1)} ★`
          }
          definition="The rating and count as the Google Business Profile reports them. This is the number the website is allowed to quote — it is read from the profile, never stored separately."
          icon={Star}
          footer={
            data.reviews.count === 0
              ? "No reviews synced yet"
              : `${formatNumber(data.reviews.count)} reviews · ${data.reviews.unreplied === 0 ? "all replied to" : `${String(data.reviews.unreplied)} without a reply`}`
          }
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Where the funnel moves</CardTitle>
            <p className="text-muted-foreground text-xs">
              Three separate charts, not one with three lines — these measures differ by
              two orders of magnitude, so a shared axis would flatten two of them into the
              floor. Compare the shapes.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <TrendBlock
              title="Social reach"
              caption="Unique accounts that saw a Facebook or Instagram post."
            >
              <MetricTrend data={data.series} dataKey="socialReach" label="Reach" slot={1} />
            </TrendBlock>
            <TrendBlock
              title="Website sessions"
              caption="GA4 sessions on example-painting.com."
            >
              <MetricTrend data={data.series} dataKey="sessions" label="Sessions" slot={3} />
            </TrendBlock>
            <TrendBlock
              title="Leads"
              caption="Contacts created in the CRM — someone asked for a price."
            >
              <MetricTrend data={data.series} dataKey="leads" label="Leads" slot={2} />
            </TrendBlock>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Leads by channel</CardTitle>
            <p className="text-muted-foreground text-xs">
              Derived from each contact&rsquo;s own source in the CRM. A source the mapping
              does not recognise appears under its own name rather than in an
              &ldquo;Other&rdquo; bucket, so a new integration is visible on day one.
            </p>
          </CardHeader>
          <CardContent>
            <ChannelBars rows={data.channels} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function TrendBlock({
  title,
  caption,
  children,
}: {
  title: string;
  caption: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="text-muted-foreground text-xs">{caption}</p>
      </div>
      {children}
    </div>
  );
}
