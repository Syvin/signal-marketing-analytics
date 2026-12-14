import { useState } from "react";
import { useQuery } from "convex/react";
import { Compass, MapPin, Phone, Star } from "lucide-react";

import { api } from "@convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { RangePicker } from "@/components/RangePicker";
import { MetricTrend } from "@/components/charts/MetricTrend";
import { formatDate, formatNumber } from "@/lib/format";

/**
 * The Google Business Profile — very likely the highest-intent source here.
 *
 * Somebody searching "painters near me" and tapping the call button is a
 * different creature from somebody who scrolled past a photo, and this page is
 * built around that distinction: how people found the listing above, what they
 * did about it below, and the ratio between them treated as the number worth
 * watching.
 *
 * The desktop/mobile and Maps/Search split is kept rather than totalled, because
 * it says something actionable. Heavy mobile Maps traffic is people standing in
 * their driveway looking for someone local; desktop Search is someone comparing
 * quotes at a kitchen table. They want different things from a listing.
 */
export function ProfilePage() {
  const [days, setDays] = useState(28);
  const overview = useQuery(api.dashboard.overview, { days });
  const rows = useQuery(
    api.profile.daily,
    overview === undefined
      ? "skip"
      : { start: overview.range.start, end: overview.range.end },
  );
  const reviews = useQuery(api.profile.recentReviews, { limit: 12 });
  const summary = useQuery(api.profile.reviewSummary, {});

  if (overview === undefined || rows === undefined) {
    return <Skeleton className="h-96 w-full" />;
  }

  const total = (pick: (row: NonNullable<typeof rows>[number]) => number | undefined): number | null => {
    const values = rows.map(pick).filter((value): value is number => value !== undefined);
    return values.length === 0 ? null : values.reduce((acc, value) => acc + value, 0);
  };

  const impressions =
    (total((row) => row.impressionsMapsDesktop) ?? 0) +
    (total((row) => row.impressionsMapsMobile) ?? 0) +
    (total((row) => row.impressionsSearchDesktop) ?? 0) +
    (total((row) => row.impressionsSearchMobile) ?? 0);

  const calls = total((row) => row.callClicks);
  const siteClicks = total((row) => row.websiteClicks);
  const directions = total((row) => row.directionRequests);

  const actions = (calls ?? 0) + (siteClicks ?? 0) + (directions ?? 0);
  const actionRate = impressions === 0 ? null : actions / impressions;

  const byDate = new Map(rows.map((row) => [row.date, row]));
  const series = overview.series.map((point) => {
    const row = byDate.get(point.date);
    const shown =
      row === undefined
        ? null
        : (row.impressionsMapsDesktop ?? 0) +
          (row.impressionsMapsMobile ?? 0) +
          (row.impressionsSearchDesktop ?? 0) +
          (row.impressionsSearchMobile ?? 0);
    return {
      date: point.date,
      impressions: shown,
      calls: row?.callClicks ?? null,
    };
  });

  const splits = [
    { label: "Maps, mobile", value: total((row) => row.impressionsMapsMobile) },
    { label: "Search, mobile", value: total((row) => row.impressionsSearchMobile) },
    { label: "Maps, desktop", value: total((row) => row.impressionsMapsDesktop) },
    { label: "Search, desktop", value: total((row) => row.impressionsSearchDesktop) },
  ];
  const splitTotal = splits.reduce((acc, split) => acc + (split.value ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Google Business Profile"
        description="How many people found the listing, and how many of them did something about it."
        actions={<RangePicker value={days} onChange={setDays} />}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Profile impressions"
          value={impressions === 0 ? "—" : formatNumber(impressions)}
          definition="Times the listing was shown in Google Search or Maps, across desktop and mobile."
          icon={MapPin}
        />
        <StatCard
          label="Calls"
          value={calls === null ? "—" : formatNumber(calls)}
          definition="Taps on the call button in the listing. The highest-intent action on this page — someone with a phone in their hand."
          icon={Phone}
        />
        <StatCard
          label="Direction requests"
          value={directions === null ? "—" : formatNumber(directions)}
          definition="Requests for directions to the business address."
          icon={Compass}
        />
        <StatCard
          label="Action rate"
          value={actionRate === null ? "—" : `${(actionRate * 100).toFixed(1)}%`}
          definition="Calls, website clicks and direction requests as a share of impressions. The number worth watching here: more impressions with a falling action rate means the listing is being shown to the wrong searches."
          icon={Star}
          footer={`${formatNumber(actions)} actions from ${formatNumber(impressions)} impressions`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Impressions and calls</CardTitle>
            <p className="text-muted-foreground text-xs">
              Two charts rather than two lines on one: impressions run in the thousands and
              calls in single figures, so a shared axis would pin the calls to the floor.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <MetricTrend
              data={series}
              dataKey="impressions"
              label="Impressions"
              slot={1}
              height={150}
            />
            <MetricTrend data={series} dataKey="calls" label="Calls" slot={2} height={120} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">How people found it</CardTitle>
            <p className="text-muted-foreground text-xs">
              Mobile Maps is someone standing outside looking for a local trade. Desktop
              Search is someone comparing quotes at a kitchen table. They want different
              things from the listing.
            </p>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {splitTotal === 0 ? (
              <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
                No impressions in this period.
              </p>
            ) : (
              splits.map((split) => (
                <div key={split.label}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <span>{split.label}</span>
                    <span className="tabular text-muted-foreground text-xs">
                      {split.value === null
                        ? "—"
                        : `${formatNumber(split.value)} · ${((split.value / splitTotal) * 100).toFixed(0)}%`}
                    </span>
                  </div>
                  <div className="bg-muted h-2 overflow-hidden rounded-full">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${String(((split.value ?? 0) / splitTotal) * 100)}%`,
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
          <CardTitle className="text-sm font-medium">Reviews</CardTitle>
          <p className="text-muted-foreground text-xs">
            {summary?.averageRating == null
              ? "Not synced yet."
              : `${summary.averageRating.toFixed(1)} ★ from ${formatNumber(summary.count)} reviews${summary.unreplied > 0 ? ` · ${String(summary.unreplied)} without a reply` : " · all replied to"}. This is the figure the website is allowed to quote — it is read from the profile rather than stored separately, so the two cannot drift apart.`}
          </p>
        </CardHeader>
        <CardContent>
          {reviews === undefined || reviews.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
              No reviews synced.
            </p>
          ) : (
            <ul className="divide-y">
              {reviews.map((review) => (
                <li key={review._id} className="space-y-1 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular text-sm font-medium">
                      {"★".repeat(review.rating)}
                      <span className="text-muted-foreground">
                        {"★".repeat(5 - review.rating)}
                      </span>
                    </span>
                    <span className="text-sm">{review.authorName ?? "Anonymous"}</span>
                    <span className="text-muted-foreground text-xs">
                      {formatDate(review.createdAt)}
                    </span>
                    {review.replied ? null : (
                      <Badge
                        variant="outline"
                        className="text-severity-warning border-severity-warning/35 bg-severity-warning/12 text-[10px]"
                      >
                        No reply
                      </Badge>
                    )}
                  </div>
                  {review.comment === undefined ? null : (
                    <p className="text-muted-foreground line-clamp-3 text-sm">
                      {review.comment}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
