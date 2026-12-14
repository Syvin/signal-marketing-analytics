import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { BellOff } from "lucide-react";

import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { formatRelative } from "@/lib/format";
import { severityMeta } from "@/lib/status";
import { cn } from "@/lib/utils";

/**
 * Alerts, deduplicated at the source.
 *
 * A credential that expired on the 3rd is one problem, not one problem per
 * morning — `alerts.raise` updates an open alert in place rather than stacking a
 * duplicate beside it, and a sync that succeeds resolves its own failure alert
 * automatically. That is what keeps this list short enough to actually read, and
 * it is why an empty list here is genuinely good news rather than a sign nobody
 * has looked.
 */
export function AlertsPage() {
  const [includeRead, setIncludeRead] = useState(false);
  const alerts = useQuery(api.alerts.list, { includeRead });
  const dismiss = useMutation(api.alerts.dismiss);
  const dismissAll = useMutation(api.alerts.dismissAll);

  if (alerts === undefined) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alerts"
        description="Raised by the syncs and the freshness watchdog. Each one resolves itself when the condition clears."
        actions={
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch
                id="include-read"
                checked={includeRead}
                onCheckedChange={setIncludeRead}
              />
              <Label htmlFor="include-read" className="text-xs">
                Show dismissed
              </Label>
            </div>
            {alerts.some((alert) => alert.readAt === undefined) ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void dismissAll({});
                }}
              >
                Dismiss all
              </Button>
            ) : null}
          </div>
        }
      />

      {alerts.length === 0 ? (
        <EmptyState
          icon={BellOff}
          title="Nothing needs attention"
          description={
            includeRead
              ? "No alerts have ever been raised."
              : "Every source is reporting and nothing is stale. Turn on 'Show dismissed' to see the history."
          }
        />
      ) : (
        <div className="space-y-2">
          {alerts.map((alert) => {
            const meta = severityMeta(alert.severity);
            const Icon = meta.icon;
            return (
              <Card
                key={alert._id}
                className={cn("py-3", alert.readAt !== undefined && "opacity-60")}
              >
                <CardContent className="flex items-start gap-3 px-4">
                  <Icon className={cn("mt-0.5 size-4 shrink-0", meta.text)} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <p className="text-sm font-medium">{alert.title}</p>
                      <span className="text-muted-foreground text-xs">
                        {meta.label} · {formatRelative(alert.createdAt)}
                      </span>
                    </div>
                    <p className="text-muted-foreground mt-0.5 text-sm whitespace-pre-line">
                      {alert.body}
                    </p>
                  </div>
                  {alert.readAt === undefined ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="shrink-0"
                      onClick={() => {
                        void dismiss({ alertId: alert._id });
                      }}
                    >
                      Dismiss
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
