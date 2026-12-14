import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The time range, as three buttons rather than a date picker.
 *
 * A calendar lets you ask any question; these three are the questions anyone
 * actually asks of a small contractor's marketing. 7 days is "how is this week
 * going", 28 is "is the trend real" (and it is four whole weeks, so it never
 * compares five Saturdays against four), 90 is "is the season turning".
 *
 * 28 rather than 30 is the load-bearing choice: a 30-day window contains an
 * uneven number of weekends, and for a business whose leads spike at weekends
 * that alone moves the period-over-period number by more than most real changes.
 */
export const RANGES = [
  { days: 7, label: "7 days" },
  { days: 28, label: "28 days" },
  { days: 90, label: "90 days" },
] as const;

export function RangePicker({
  value,
  onChange,
  className,
}: {
  value: number;
  onChange: (days: number) => void;
  className?: string | undefined;
}) {
  return (
    <div
      className={cn("bg-muted/50 inline-flex rounded-lg border p-0.5", className)}
      role="group"
      aria-label="Time range"
    >
      {RANGES.map((range) => (
        <Button
          key={range.days}
          type="button"
          size="sm"
          variant="ghost"
          aria-pressed={value === range.days}
          onClick={() => {
            onChange(range.days);
          }}
          className={cn(
            "h-7 px-2.5 text-xs font-medium",
            value === range.days
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground",
          )}
        >
          {range.label}
        </Button>
      ))}
    </div>
  );
}
