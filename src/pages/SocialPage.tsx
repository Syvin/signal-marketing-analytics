import { useState } from "react";
import { useQuery } from "convex/react";
import { Eye, Heart, MessageCircle, Users } from "lucide-react";

import { api } from "@convex/_generated/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { RangePicker } from "@/components/RangePicker";
import { MetricTrend } from "@/components/charts/MetricTrend";
import { formatCompact, formatDate, formatNumber } from "@/lib/format";

/**
 * Facebook and Instagram.
 *
 * The two platforms get one page but never one number. Reach on Instagram and
 * reach on Facebook are computed differently enough by Meta that a combined total
 * is not a quantity anybody can act on; what is useful is seeing them beside each
 * other with the same shape of chart, so the comparison is the reader's to make.
 *
 * Where a metric is missing the card says "not reported" rather than showing a
 * zero. Meta retires page metrics between API versions, and a zero would read as
 * a collapse in performance rather than as a change in what Meta will tell us.
 */
const POST_WINDOW_DAYS = 60;

export function SocialPage() {
  const [days, setDays] = useState(28);
  const overview = useQuery(api.dashboard.overview, { days });
  const rows = useQuery(
    api.social.daily,
    overview === undefined
      ? "skip"
      : { start: overview.range.start, end: overview.range.end },
  );
  const posts = useQuery(api.social.topPosts, { sinceDays: POST_WINDOW_DAYS, limit: 24 });

  if (overview === undefined || rows === undefined) {
    return <Skeleton className="h-96 w-full" />;
  }

  const byPlatform = {
    facebook: rows.filter((row) => row.platform === "facebook"),
    instagram: rows.filter((row) => row.platform === "instagram"),
  } as const;

  const series = (platform: "facebook" | "instagram") => {
    const map = new Map(byPlatform[platform].map((row) => [row.date, row]));
    return overview.series.map((point) => ({
      date: point.date,
      reach: map.get(point.date)?.reach ?? null,
      impressions: map.get(point.date)?.impressions ?? null,
      engagements: map.get(point.date)?.engagements ?? null,
    }));
  };

  const total = (
    platform: "facebook" | "instagram",
    pick: (row: NonNullable<typeof rows>[number]) => number | undefined,
  ): number | null => {
    const values = byPlatform[platform].map(pick).filter((v): v is number => v !== undefined);
    return values.length === 0 ? null : values.reduce((acc, v) => acc + v, 0);
  };

  const followers = (platform: "facebook" | "instagram"): number | null => {
    // A level, not a sum: the newest day that reported one is the current count.
    const withFollowers = byPlatform[platform]
      .filter((row) => row.followers !== undefined)
      .sort((a, b) => b.date.localeCompare(a.date));
    return withFollowers[0]?.followers ?? null;
  };

  const sortedPosts = [...(posts ?? [])].sort(
    (a, b) => (b.reach ?? b.impressions ?? 0) - (a.reach ?? a.impressions ?? 0),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Social"
        description="Facebook and Instagram, shown side by side rather than added together — Meta computes reach differently on each, so a combined total is not a number anyone can act on."
        actions={<RangePicker value={days} onChange={setDays} />}
      />

      {(["facebook", "instagram"] as const).map((platform) => (
        <Card key={platform}>
          <CardHeader>
            <CardTitle className="text-sm font-medium">
              {platform === "facebook" ? "Facebook Page" : "Instagram"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Reach"
                value={nullable(total(platform, (row) => row.reach))}
                definition="Unique accounts that saw a post. Meta counts a person once however many times they scrolled past."
                icon={Users}
              />
              <StatCard
                label="Impressions"
                value={nullable(total(platform, (row) => row.impressions))}
                definition="Total times posts were displayed, including repeat views by the same person. Always at or above reach."
                icon={Eye}
              />
              <StatCard
                label="Engagements"
                value={nullable(total(platform, (row) => row.engagements))}
                definition="Reactions, comments, shares and clicks on posts."
                icon={Heart}
              />
              <StatCard
                label="Followers"
                value={nullable(followers(platform))}
                definition="Current audience size — a level rather than a total, so it is read from the most recent day, not summed."
                icon={MessageCircle}
              />
            </div>

            <MetricTrend
              data={series(platform)}
              dataKey="reach"
              label="Reach"
              slot={platform === "facebook" ? 1 : 5}
              height={160}
            />
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Posts, last 60 days</CardTitle>
          <p className="text-muted-foreground text-xs">
            Sorted by reach. Post-level insights disappear for older and boosted posts, so a
            post with no reach figure still shows its likes and comments rather than
            vanishing.
          </p>
        </CardHeader>
        <CardContent>
          {sortedPosts.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
              No posts synced for this period.
            </p>
          ) : (
            <ul className="divide-y">
              {sortedPosts.map((post) => (
                <li key={post._id} className="flex items-start gap-3 py-3">
                  {post.thumbnailUrl === undefined ? (
                    <div className="bg-muted size-12 shrink-0 rounded" aria-hidden />
                  ) : (
                    <img
                      src={post.thumbnailUrl}
                      alt=""
                      className="size-12 shrink-0 rounded object-cover"
                      loading="lazy"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="text-[10px]">
                        {post.platform === "facebook" ? "Facebook" : "Instagram"}
                      </Badge>
                      <span className="text-muted-foreground text-xs">
                        {formatDate(post.publishedAt)}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-sm">
                      {post.caption ?? <span className="text-muted-foreground">No caption</span>}
                    </p>
                  </div>
                  <dl className="text-muted-foreground hidden shrink-0 gap-4 text-xs sm:flex">
                    <Metric label="Reach" value={post.reach ?? post.impressions} />
                    <Metric label="Likes" value={post.likes} />
                    <Metric label="Comments" value={post.comments} />
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="text-right">
      <dt className="text-[10px] tracking-wide uppercase">{label}</dt>
      <dd className="tabular text-foreground text-sm">
        {value === undefined ? "—" : formatCompact(value)}
      </dd>
    </div>
  );
}

/** A metric the platform did not report reads as a dash, never as a zero. */
function nullable(value: number | null): string {
  return value === null ? "—" : formatNumber(value);
}
