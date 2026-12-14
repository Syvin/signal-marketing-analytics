import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

import { cn } from "@/lib/utils";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  AXIS,
  GRID,
  LINE_WIDTH,
  formatAxisDate,
  formatAxisNumber,
} from "./chart-chrome";

/**
 * One measure over time, on its own axis.
 *
 * Deliberately single-series. Reach runs to five figures, sessions to three and
 * leads to two; putting them on one chart needs either a second y-scale — which
 * manufactures a correlation that is not in the data — or a log axis nobody
 * reads correctly. Three of these stacked with a shared x-range says the same
 * thing honestly, and the eye compares the SHAPES, which is the actual question.
 *
 * `connectNulls` is off. A day a source did not report draws as a gap, because
 * that is what it is; bridging it would invent a value.
 */
export function MetricTrend({
  data,
  dataKey,
  label,
  slot = 1,
  baseline,
  height = 140,
  valueFormatter,
  className,
}: {
  data: readonly Record<string, string | number | null>[];
  dataKey: string;
  label: string;
  slot?: 1 | 2 | 3 | 4 | 5;
  /** A horizontal reference at the previous period's daily average, when known. */
  baseline?: number | undefined;
  height?: number;
  valueFormatter?: ((value: number) => string) | undefined;
  className?: string | undefined;
}) {
  const config: ChartConfig = {
    [dataKey]: { label, color: `var(--chart-${String(slot)})` },
  };

  const hasAnyValue = data.some((row) => typeof row[dataKey] === "number");

  if (!hasAnyValue) {
    return (
      <div
        className="text-muted-foreground flex items-center justify-center rounded-lg border border-dashed px-4 text-center text-xs"
        style={{ height }}
      >
        {label} has not been reported for this period.
      </div>
    );
  }

  return (
    // `aspect-auto w-full` overrides shadcn's default `aspect-video`: these charts
    // are given an explicit height, and an aspect ratio on top of that derives a
    // width from it — which is why they otherwise render as a narrow strip
    // stranded on the left of a wide card.
    <ChartContainer
      config={config}
      className={cn("aspect-auto w-full", className)}
      style={{ height }}
    >
      <AreaChart
        data={[...data]}
        margin={{ left: 4, right: 8, top: 8, bottom: 0 }}
      >
        <defs>
          <linearGradient id={`fill-${dataKey}`} x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={`var(--color-${dataKey})`}
              stopOpacity={0.28}
            />
            <stop
              offset="100%"
              stopColor={`var(--color-${dataKey})`}
              stopOpacity={0.02}
            />
          </linearGradient>
        </defs>
        <CartesianGrid {...GRID} />
        <XAxis
          dataKey="date"
          {...AXIS}
          tickFormatter={(value: unknown) => formatAxisDate(String(value))}
        />
        {/* Every metric in this app is a count of something, so a "0.75" tick is
            never meaningful — and on a series that tops out at 3 calls a day,
            recharts produces them by default. */}
        <YAxis
          {...AXIS}
          width={44}
          allowDecimals={false}
          tickFormatter={formatAxisNumber}
        />
        {baseline === undefined ? null : (
          // Dashed, because it is the one series here that is computed rather
          // than measured — dashing carries that meaning and is reserved for it.
          <ReferenceLine
            y={baseline}
            stroke="var(--chart-axis)"
            strokeDasharray="4 4"
            strokeWidth={1}
          />
        )}
        <ChartTooltip
          cursor={{ stroke: "var(--chart-axis)", strokeWidth: 1 }}
          content={
            <ChartTooltipContent
              labelFormatter={(value: unknown) => formatAxisDate(String(value))}
              {...(valueFormatter
                ? {
                    formatter: (value: unknown) =>
                      typeof value === "number"
                        ? valueFormatter(value)
                        : String(value),
                  }
                : {})}
            />
          }
        />
        <Area
          dataKey={dataKey}
          type="monotone"
          stroke={`var(--color-${dataKey})`}
          strokeWidth={LINE_WIDTH}
          fill={`url(#fill-${dataKey})`}
          dot={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
          connectNulls={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
