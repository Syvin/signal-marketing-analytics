import { DeltaChip } from "@/components/StatCard";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export type ChannelRow = {
  readonly channel: string;
  readonly count: number;
  readonly previous: number;
};

/**
 * Leads by channel, as plain HTML bars rather than a charting library.
 *
 * Three reasons this is not a `<BarChart>`:
 *
 *  - **Every bar is directly labelled**, because there are rarely more than eight
 *    channels and the number matters more than the shape. Once every bar carries
 *    its value, the axis is redundant and the chart is really a table with a
 *    length cue.
 *  - **The labels are long.** "Google Business Profile" rotated 45° on an x-axis
 *    is the classic unreadable chart; horizontal rows solve it for free.
 *  - **Each row carries its own period-over-period delta**, which a bar chart has
 *    nowhere to put.
 *
 * One hue for every bar. Length already encodes the magnitude, and colouring each
 * bar differently would burn the only free channel on information that is already
 * there — and imply the channels are a categorical series rather than one measure
 * split by a dimension.
 */
export function ChannelBars({
  rows,
  emptyMessage = "No leads in this period.",
  className,
}: {
  rows: readonly ChannelRow[];
  emptyMessage?: string;
  className?: string | undefined;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm">
        {emptyMessage}
      </p>
    );
  }

  const max = Math.max(...rows.map((row) => row.count), 1);
  const total = rows.reduce((acc, row) => acc + row.count, 0);

  return (
    <div className={cn("space-y-2.5", className)}>
      {rows.map((row) => {
        const share = total === 0 ? 0 : row.count / total;
        const percent =
          row.previous === 0 ? null : ((row.count - row.previous) / row.previous) * 100;

        return (
          <div key={row.channel} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="min-w-0">
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <span className="truncate text-sm">{row.channel}</span>
                <span className="text-muted-foreground tabular shrink-0 text-xs">
                  {(share * 100).toFixed(0)}%
                </span>
              </div>
              <div className="bg-muted h-2 overflow-hidden rounded-full">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${String((row.count / max) * 100)}%`,
                    background: "var(--chart-1)",
                  }}
                  role="img"
                  aria-label={`${row.channel}: ${formatNumber(row.count)} leads`}
                />
              </div>
            </div>
            <div className="flex w-24 shrink-0 items-baseline justify-end gap-2">
              <span className="tabular text-sm font-medium">{formatNumber(row.count)}</span>
              {percent === null ? (
                <span className="text-muted-foreground text-xs">
                  {row.count > 0 ? "new" : ""}
                </span>
              ) : (
                <DeltaChip percent={percent} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
