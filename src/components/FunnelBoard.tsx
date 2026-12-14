import { ChevronRight, Info } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { DeltaChip } from "@/components/StatCard";
import { formatCompact, formatNumber, formatRatio } from "@/lib/format";
import { cn } from "@/lib/utils";

export type FunnelStageView = {
  readonly key: string;
  readonly label: string;
  readonly definition: string;
  readonly value: number | null;
  readonly previous: number | null;
  readonly overlapping: boolean;
  readonly components: readonly {
    label: string;
    value: number | null;
    definition: string;
  }[];
};

export type FunnelLinkView = {
  readonly from: string;
  readonly to: string;
  readonly indicator: number | null;
  readonly crossSystem: boolean;
};

/**
 * The five stages, left to right, with the ratio between each pair.
 *
 * Drawn as equal-width cards rather than as a tapering funnel shape, and that is
 * the most important decision on this screen. A tapering funnel asserts that each
 * band is a subset of the one above it. Here it would be a lie: Facebook counts
 * accounts that scrolled past, Google counts search results, GA4 counts browser
 * sessions and the CRM counts phone numbers. The same customer can be in all four
 * or appear only at the bottom because they saw a van in the street, and nothing
 * in the available data can deduplicate them.
 *
 * So the ratios between stages are labelled **"indicator"** where they cross a
 * system boundary and **"conversion"** only where both sides come from the CRM
 * and count the same entities. The difference is marked in the UI, not just in a
 * comment, because a reader who treats a 0.3% reach-to-lead indicator as a
 * conversion rate will draw a completely wrong conclusion from it.
 */
export function FunnelBoard({
  stages,
  links,
  className,
}: {
  stages: readonly FunnelStageView[];
  links: readonly FunnelLinkView[];
  className?: string | undefined;
}) {
  const linkFrom = new Map(links.map((link) => [link.from, link]));

  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))]",
        className,
      )}
    >
      {stages.map((stage, index) => {
        const link = linkFrom.get(stage.key);
        const delta =
          stage.value !== null &&
          stage.previous !== null &&
          stage.previous !== 0
            ? ((stage.value - stage.previous) / stage.previous) * 100
            : null;

        return (
          // The cell is a flex column so the ratio label below the card is part
          // of the cell's own flow. With the card stretched by `h-full` instead,
          // the label sat outside the stretched box and was clipped behind the
          // next card as soon as the grid stacked at phone width.
          <div key={stage.key} className="relative flex flex-col">
            <Card className="flex-1 gap-0 py-4">
              <CardContent className="px-4">
                <div className="flex items-start justify-between gap-2">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="text-muted-foreground cursor-help text-xs font-medium tracking-wide uppercase decoration-dotted underline-offset-4 hover:underline">
                        {stage.label}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs">
                      {stage.definition}
                    </TooltipContent>
                  </Tooltip>
                  {stage.overlapping ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info
                          className="text-muted-foreground size-3.5 shrink-0 cursor-help"
                          aria-label="These components can count the same person twice"
                        />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">
                        Measured by two systems that cannot see each other, so
                        one person can be counted twice. Track the direction,
                        not the absolute total.
                      </TooltipContent>
                    </Tooltip>
                  ) : null}
                </div>

                <div className="mt-2 flex items-baseline gap-2">
                  {stage.value === null ? (
                    <span className="text-muted-foreground text-2xl font-semibold">
                      —
                    </span>
                  ) : (
                    <span className="text-2xl font-semibold">
                      {formatNumber(stage.value)}
                    </span>
                  )}
                  {delta === null ? null : <DeltaChip percent={delta} />}
                </div>

                {stage.value === null ? (
                  <p className="text-muted-foreground mt-1.5 text-xs">
                    Not connected yet
                  </p>
                ) : stage.components.length > 0 ? (
                  <ul className="mt-2 space-y-0.5">
                    {stage.components.map((component) => (
                      <li
                        key={component.label}
                        className="text-muted-foreground flex items-baseline justify-between gap-2 text-xs"
                      >
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="cursor-help truncate decoration-dotted underline-offset-2 hover:underline">
                              {component.label}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">
                            {component.definition}
                          </TooltipContent>
                        </Tooltip>
                        <span className="tabular shrink-0">
                          {component.value === null
                            ? "—"
                            : formatCompact(component.value)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </CardContent>
            </Card>

            {/* The ratio sits between the cards it relates, not inside either. */}
            {link !== undefined && index < stages.length - 1 ? (
              <div
                className="pointer-events-none absolute top-1/2 -right-1 z-10 hidden -translate-y-1/2 lg:block"
                aria-hidden
              >
                <ChevronRight className="text-border size-4" />
              </div>
            ) : null}

            {link !== undefined && index < stages.length - 1 ? (
              <p className="text-muted-foreground mt-1.5 text-center text-[11px] lg:text-right">
                {link.indicator === null ? (
                  "—"
                ) : (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-help decoration-dotted underline-offset-2 hover:underline">
                        <span className="tabular">
                          {formatRatio(link.indicator)}
                        </span>{" "}
                        {link.crossSystem ? "indicator" : "conversion"}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs">
                      {link.crossSystem
                        ? "The two sides are counted by different systems, so this is not a conversion rate. It is useful for watching the direction over time, not as an absolute."
                        : "Both sides come from the CRM and count the same opportunities, so this is a real conversion rate."}
                    </TooltipContent>
                  </Tooltip>
                )}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
