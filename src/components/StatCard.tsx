import { ArrowDown, ArrowUp, Minus, type LucideIcon } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatDeltaPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

export type DeltaDirection = "up-good" | "up-bad" | "neutral";

/**
 * The headline number is the chart. A one-bar bar chart would say less.
 *
 * `definition` is required rather than optional on purpose: every metric label in
 * this app defines itself where it is shown, so nobody has to guess what
 * "key events" or "authority score" means.
 */
export function StatCard({
  label,
  value,
  definition,
  icon: Icon,
  deltaPercent,
  deltaDirection = "up-good",
  footer,
  className,
}: {
  label: string;
  value: string;
  definition: string;
  icon?: LucideIcon | undefined;
  deltaPercent?: number | undefined;
  deltaDirection?: DeltaDirection;
  footer?: React.ReactNode;
  className?: string | undefined;
}) {
  return (
    <Card className={cn("gap-0 py-4", className)}>
      <CardContent className="px-4">
        <div className="flex items-start justify-between gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-muted-foreground cursor-help text-xs font-medium tracking-wide uppercase decoration-dotted underline-offset-4 hover:underline">
                {label}
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">{definition}</TooltipContent>
          </Tooltip>
          {Icon ? <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden /> : null}
        </div>

        {/* Proportional figures: tabular-nums makes a large standalone number read loose. */}
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-2xl font-semibold">{value}</span>
          {deltaPercent === undefined ? null : (
            <DeltaChip percent={deltaPercent} direction={deltaDirection} />
          )}
        </div>

        {footer ? <div className="text-muted-foreground mt-1.5 text-xs">{footer}</div> : null}
      </CardContent>
    </Card>
  );
}

export function DeltaChip({
  percent,
  direction = "up-good",
  className,
}: {
  percent: number;
  direction?: DeltaDirection;
  className?: string | undefined;
}) {
  const flat = Math.abs(percent) < 0.05;
  const rising = percent > 0;
  const good = direction === "neutral" ? null : direction === "up-good" ? rising : !rising;

  const Icon = flat ? Minus : rising ? ArrowUp : ArrowDown;
  const tone =
    flat || good === null
      ? "text-muted-foreground"
      : good
        ? "text-delta-up"
        : "text-delta-down";

  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", tone, className)}>
      <Icon className="size-3" aria-hidden />
      <span className="tabular">{flat ? "0.0%" : formatDeltaPercent(percent)}</span>
    </span>
  );
}
