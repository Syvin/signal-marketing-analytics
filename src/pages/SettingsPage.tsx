import { useState } from "react";
import { useAction, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  CheckCircle2,
  CircleSlash,
  OctagonAlert,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";

import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/PageHeader";
import { formatDateTime, formatNumber, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The second most useful screen in the app, and the one that saves the most time.
 *
 * A chart that flattens tells you nothing about why. These rows are what separate
 * "reach genuinely fell" from "the Meta token expired on the 4th" — two states
 * that look identical everywhere else and could not need more different
 * responses. Every status carries an icon and a word as well as a colour, because
 * red-against-green alone is not separable for a large share of readers.
 *
 * `missingMetrics` is shown prominently rather than tucked away. It is the
 * early-warning system for the next Meta deprecation: a metric silently vanishing
 * from the API looks exactly like a flat line until somebody notices, and this is
 * where they notice.
 */

const SOURCE_LABEL: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  gbp: "Google Business Profile",
  ga4: "Website analytics (GA4)",
  gsc: "Search Console",
  ghl: "CRM (GoHighLevel)",
};

const SOURCE_CREDENTIAL: Record<string, string> = {
  facebook: "META_ACCESS_TOKEN",
  instagram: "META_ACCESS_TOKEN",
  gbp: "GOOGLE_REFRESH_TOKEN",
  ga4: "GOOGLE_REFRESH_TOKEN + GA4_PROPERTY_ID",
  gsc: "GOOGLE_REFRESH_TOKEN + GSC_SITE_URL",
  ghl: "GHL_API_TOKEN",
};

const STATUS_META = {
  ok: {
    label: "Healthy",
    icon: CheckCircle2,
    className:
      "text-health-excellent bg-health-excellent/12 border-health-excellent/35",
  },
  partial: {
    label: "Partial",
    icon: TriangleAlert,
    className:
      "text-health-warning bg-health-warning/12 border-health-warning/35",
  },
  error: {
    label: "Failing",
    icon: OctagonAlert,
    className:
      "text-health-critical bg-health-critical/12 border-health-critical/35",
  },
  skipped: {
    label: "Not connected",
    icon: CircleSlash,
    className: "text-muted-foreground bg-muted border-border",
  },
} as const;

export function SettingsPage() {
  const runs = useQuery(api.syncRuns.latestBySource, {});
  const recent = useQuery(api.syncRuns.recent, { limit: 40 });
  const freshness = useQuery(api.health.freshnessReport, {});
  const syncNow = useAction(api.sync.now);
  const [pending, setPending] = useState(false);

  const trigger = (backfill: boolean) => {
    setPending(true);
    void syncNow({ backfill })
      .then(() => {
        toast.success(
          backfill
            ? "Backfill started. It pulls months of history from five APIs, so give it a few minutes."
            : "Sync started. The rows below update as each source finishes.",
        );
      })
      .catch((cause: unknown) => {
        toast.error(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        setPending(false);
      });
  };

  const freshnessBySource = new Map(
    (freshness ?? []).map((row) => [row.source, row]),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Which sources are connected, when each last ran, and what it said if it failed."
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => {
                trigger(false);
              }}
            >
              <RefreshCw
                className={cn("size-4", pending && "animate-spin")}
                aria-hidden
              />
              Sync now
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => {
                trigger(true);
              }}
            >
              Backfill history
            </Button>
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Sources</CardTitle>
        </CardHeader>
        <CardContent>
          {runs === undefined ? (
            <Skeleton className="h-40 w-full" />
          ) : runs.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
              Nothing has run yet. Press &ldquo;Sync now&rdquo; once the
              credentials are set — docs/SETUP.md walks through all three.
            </p>
          ) : (
            <ul className="divide-y">
              {runs.map((run) => {
                const meta = STATUS_META[run.status];
                const Icon = meta.icon;
                const fresh = freshnessBySource.get(run.source);
                return (
                  <li
                    key={run._id}
                    className="flex flex-wrap items-start gap-3 py-3"
                  >
                    {/* Fixed width: a ragged status column makes the source
                        names it labels impossible to scan down. */}
                    <Badge
                      variant="outline"
                      className={cn(
                        "w-32 shrink-0 justify-center gap-1.5 font-medium",
                        meta.className,
                      )}
                    >
                      <Icon className="size-3.5" aria-hidden />
                      {meta.label}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {SOURCE_LABEL[run.source] ?? run.source}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {run.status === "skipped"
                          ? `Needs ${SOURCE_CREDENTIAL[run.source] ?? "a credential"}`
                          : `Last run ${formatRelative(run.startedAt)}${
                              run.rowsWritten === undefined
                                ? ""
                                : ` · ${formatNumber(run.rowsWritten)} rows`
                            }${
                              fresh?.latestDate == null
                                ? ""
                                : ` · newest data ${fresh.latestDate}`
                            }`}
                      </p>
                      {run.missingMetrics === undefined ? null : (
                        <p className="text-health-warning mt-1 text-xs">
                          Metrics the API refused:{" "}
                          {run.missingMetrics.join(", ")}. These are usually
                          retired at a Graph API version boundary.
                        </p>
                      )}
                      {run.error === undefined ? null : (
                        <p className="text-muted-foreground bg-muted/50 mt-1 overflow-x-auto rounded px-2 py-1 font-mono text-[11px]">
                          {run.error}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Recent runs</CardTitle>
          <p className="text-muted-foreground text-xs">
            Every leg of every run, newest first. A run that succeeded while
            writing zero rows is the failure worth looking for — it looks like
            success everywhere else.
          </p>
        </CardHeader>
        <CardContent>
          {recent === undefined ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="text-muted-foreground border-b text-xs">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Source</th>
                    <th className="px-3 py-2 text-left font-medium">Status</th>
                    <th className="px-3 py-2 text-right font-medium">Rows</th>
                    <th className="px-3 py-2 text-left font-medium">Started</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {recent.map((run) => (
                    <tr key={run._id}>
                      <td className="px-3 py-2">
                        {SOURCE_LABEL[run.source] ?? run.source}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            "text-xs",
                            run.status === "error" && "text-health-critical",
                          )}
                        >
                          {STATUS_META[run.status].label}
                        </span>
                      </td>
                      <td className="tabular px-3 py-2 text-right">
                        {run.rowsWritten === undefined
                          ? "—"
                          : formatNumber(run.rowsWritten)}
                      </td>
                      <td className="text-muted-foreground px-3 py-2 text-xs whitespace-nowrap">
                        {formatDateTime(run.startedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
