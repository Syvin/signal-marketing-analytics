import { useState } from "react";
import { useQuery } from "convex/react";
import { Globe, MousePointerClick, Search, Target } from "lucide-react";

import { api } from "@convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { RangePicker } from "@/components/RangePicker";
import { MetricTrend } from "@/components/charts/MetricTrend";
import {
  formatCompact,
  formatDayLabel,
  formatNumber,
  formatPosition,
  formatRatio,
} from "@/lib/format";

/**
 * The website: GA4 for what happened on it, Search Console for how people got
 * there from Google.
 *
 * The two disagree about time and the page says so out loud. GA4 is current
 * through yesterday; Search Console finalises about three days back, so its
 * window ends earlier. Reconciling them by truncating GA4 would throw away good
 * data; pretending they cover the same days would make every Search Console
 * number look like a shortfall. Labelling the difference is the honest option and
 * it is what the caption under the search block does.
 */
export function WebsitePage() {
  const [days, setDays] = useState(28);
  const overview = useQuery(api.dashboard.overview, { days });
  const site = useQuery(
    api.website.siteDaily,
    overview === undefined
      ? "skip"
      : { start: overview.range.start, end: overview.range.end },
  );
  const channels = useQuery(
    api.website.channels,
    overview === undefined
      ? "skip"
      : { start: overview.range.start, end: overview.range.end },
  );
  const queries = useQuery(api.website.searchTerms, {
    dimension: "query",
    limit: 25,
  });
  const pages = useQuery(api.website.landingPages, { limit: 25 });

  if (overview === undefined || site === undefined) {
    return <Skeleton className="h-96 w-full" />;
  }

  const total = (
    pick: (row: NonNullable<typeof site>[number]) => number | undefined,
  ): number | null => {
    const values = site
      .map(pick)
      .filter((value): value is number => value !== undefined);
    return values.length === 0
      ? null
      : values.reduce((acc, value) => acc + value, 0);
  };

  const sessions = total((row) => row.sessions);
  const users = total((row) => row.totalUsers);
  const engaged = total((row) => row.engagedSessions);
  const keyEvents = total((row) => row.keyEvents);

  const channelTotal = (channels ?? []).reduce(
    (acc, row) => acc + row.sessions,
    0,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Website"
        description="example-painting.com — traffic from GA4, and the Google searches behind it from Search Console."
        actions={<RangePicker value={days} onChange={setDays} />}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Sessions"
          value={sessions === null ? "—" : formatNumber(sessions)}
          definition="Visits to the site. One person browsing twice in a day is two sessions."
          icon={Globe}
        />
        <StatCard
          label="Users"
          value={users === null ? "—" : formatNumber(users)}
          definition="Distinct people, as far as GA4 can tell. Always at or below sessions."
          icon={MousePointerClick}
        />
        <StatCard
          label="Engaged sessions"
          value={engaged === null ? "—" : formatNumber(engaged)}
          definition="Sessions lasting over 10 seconds, or with a key event, or with two or more pageviews. The rest were bounces."
          icon={Target}
          footer={
            sessions === null || engaged === null || sessions === 0
              ? undefined
              : `${((engaged / sessions) * 100).toFixed(0)}% of sessions`
          }
        />
        <StatCard
          label="Key events"
          value={keyEvents === null ? "—" : formatNumber(keyEvents)}
          definition="GA4 key events — whatever has been marked as a conversion in the property, usually a form submission. If this reads 0 with healthy traffic, no key event is configured in GA4."
          icon={Search}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Sessions</CardTitle>
          </CardHeader>
          <CardContent>
            <MetricTrend
              data={overview.series}
              dataKey="sessions"
              label="Sessions"
              slot={3}
              height={200}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">
              Where traffic came from
            </CardTitle>
            <p className="text-muted-foreground text-xs">
              GA4&rsquo;s default channel grouping. A row named
              &ldquo;(other)&rdquo; is GA4&rsquo;s own overflow bucket and is
              kept rather than dropped, so the split still sums to the site
              total.
            </p>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {channels === undefined || channels.length === 0 ? (
              <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
                No channel data for this period.
              </p>
            ) : (
              channels.slice(0, 8).map((row) => (
                <div key={row.channel}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <span className="truncate">{row.channel}</span>
                    <span className="tabular text-muted-foreground shrink-0 text-xs">
                      {formatNumber(row.sessions)}
                    </span>
                  </div>
                  <div className="bg-muted h-2 overflow-hidden rounded-full">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${String(channelTotal === 0 ? 0 : (row.sessions / channelTotal) * 100)}%`,
                        background: "var(--chart-1)",
                      }}
                    />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Search</CardTitle>
          <p className="text-muted-foreground text-xs">
            {queries === undefined || queries.length === 0
              ? "Search Console has not synced yet."
              : `${formatDayLabel(queries[0]?.windowStart ?? "")} – ${formatDayLabel(queries[0]?.windowEnd ?? "")}. This window ends about three days earlier than the traffic above, because Search Console finalises data on a lag — the two are not meant to line up.`}
          </p>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="queries">
            <TabsList>
              <TabsTrigger value="queries">Top queries</TabsTrigger>
              <TabsTrigger value="pages">Top pages</TabsTrigger>
            </TabsList>

            <TabsContent value="queries" className="mt-3">
              <SearchTable
                rows={(queries ?? []).map((row) => ({
                  key: row.value,
                  clicks: row.clicks,
                  impressions: row.impressions,
                  ctr: row.ctr,
                  position: row.position,
                }))}
                emptyMessage="No queries — check the domain is a verified property on the Google account behind the credential."
              />
            </TabsContent>

            <TabsContent value="pages" className="mt-3">
              {pages === undefined || pages.length === 0 ? (
                <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
                  No landing pages yet.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="text-muted-foreground border-b text-xs">
                      <tr>
                        <th className="w-full px-3 py-2 text-left font-medium">
                          Landing page
                        </th>
                        <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                          Sessions
                        </th>
                        <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                          Users
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {pages.map((page) => (
                        <tr key={page.path}>
                          <td className="max-w-0 truncate px-3 py-2">
                            {page.path}
                          </td>
                          <td className="tabular px-3 py-2 text-right">
                            {formatNumber(page.sessions)}
                          </td>
                          <td className="tabular text-muted-foreground px-3 py-2 text-right">
                            {formatNumber(page.totalUsers)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}

function SearchTable({
  rows,
  emptyMessage,
}: {
  rows: readonly {
    key: string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
  }[];
  emptyMessage: string;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
        {emptyMessage}
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="text-muted-foreground border-b text-xs">
          <tr>
            <th className="w-full px-3 py-2 text-left font-medium">Query</th>
            <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
              Clicks
            </th>
            <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
              Impressions
            </th>
            <th className="px-3 py-2 text-right font-medium">CTR</th>
            {/* Lower is better — the one metric in this app where down is good. */}
            <th className="px-3 py-2 text-right font-medium">Avg. position</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => (
            <tr key={row.key}>
              <td className="max-w-0 truncate px-3 py-2">{row.key}</td>
              <td className="tabular px-3 py-2 text-right whitespace-nowrap">
                {formatNumber(row.clicks)}
              </td>
              <td className="tabular text-muted-foreground px-3 py-2 text-right">
                {formatCompact(row.impressions)}
              </td>
              <td className="tabular text-muted-foreground px-3 py-2 text-right">
                {formatRatio(row.ctr)}
              </td>
              <td className="tabular px-3 py-2 text-right">
                {formatPosition(row.position)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
