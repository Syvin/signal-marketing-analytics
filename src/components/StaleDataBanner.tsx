import { AlertTriangle } from "lucide-react";
import { useQuery } from "convex/react";

import { api } from "@convex/_generated/api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/**
 * Sits above every page, outside the routed content.
 *
 * Whether the numbers underneath are current is not a property of whichever
 * screen you happen to be on, and it must not wait for a lazy route to resolve.
 * A source that has never been connected is deliberately NOT mentioned here —
 * that is a setup task, and the Settings page says so; this banner is only for
 * data that used to arrive and has stopped.
 */
export function StaleDataBanner() {
  const report = useQuery(api.health.freshnessReport, {});
  if (report === undefined) return null;

  const stale = report.filter((row) => row.stale && row.configured);
  if (stale.length === 0) return null;

  return (
    <Alert className="border-health-warning/40 bg-health-warning/10">
      <AlertTriangle className="text-health-warning size-4" aria-hidden />
      <AlertTitle>Some numbers are out of date</AlertTitle>
      <AlertDescription>
        {stale
          .map((row) =>
            row.latestDate === null
              ? `${row.label} has never written a row`
              : `${row.label} is ${String(row.daysBehind ?? 0)} days behind`,
          )
          .join(" · ")}
        . The Settings page shows the last run for each source and why it stopped.
      </AlertDescription>
    </Alert>
  );
}
