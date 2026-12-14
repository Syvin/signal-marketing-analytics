import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * A 30-ish point trend inside a card row. Deliberately hand-rolled SVG rather
 * than a charting library: at this size the axes, tooltip and container logic are
 * all overhead, and a card grid renders dozens of these at once.
 *
 * It carries no tooltip by design — the value it summarises is always printed
 * beside it, so nothing here is reachable only by hover.
 */
export function Sparkline({
  values,
  label,
  className,
  width = 96,
  height = 28,
}: {
  values: readonly number[];
  label: string;
  className?: string | undefined;
  width?: number;
  height?: number;
}) {
  const gradientId = useId();

  if (values.length < 2) {
    return (
      <div
        className={cn("bg-muted/50 rounded-sm", className)}
        style={{ width, height }}
        role="img"
        aria-label={`${label}: not enough data`}
      />
    );
  }

  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const stepX = width / (values.length - 1);
  const pad = 2;
  const usable = height - pad * 2;

  const points = values.map((value, index) => {
    const x = index * stepX;
    const y = pad + usable - ((value - min) / span) * usable;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const line = `M${points.join(" L")}`;
  const area = `${line} L${width.toFixed(2)},${height} L0,${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("overflow-visible", className)}
      role="img"
      aria-label={`${label}: ${values.length} day trend, from ${min} to ${max}`}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.3} />
          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path
        d={line}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
