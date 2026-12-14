import {
  AlertTriangle,
  CheckCircle2,
  CircleAlert,
  Info,
  OctagonAlert,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";

export type HealthLevel = "excellent" | "good" | "warning" | "critical";
export type Severity = "info" | "warning" | "critical";

export type StatusMeta = {
  readonly label: string;
  /** Never omit this. Status colour alone is not separable for colour-vision deficiency. */
  readonly icon: LucideIcon;
  readonly text: string;
  readonly bg: string;
  readonly border: string;
  /** For charts and inline SVG, which cannot use Tailwind utilities. */
  readonly cssVar: string;
};

const HEALTH: Record<HealthLevel, StatusMeta> = {
  excellent: {
    label: "Excellent",
    icon: ShieldCheck,
    text: "text-health-excellent",
    bg: "bg-health-excellent/12",
    border: "border-health-excellent/35",
    cssVar: "var(--health-excellent)",
  },
  good: {
    label: "Good",
    icon: CheckCircle2,
    text: "text-health-good",
    bg: "bg-health-good/12",
    border: "border-health-good/35",
    cssVar: "var(--health-good)",
  },
  warning: {
    label: "Warning",
    icon: AlertTriangle,
    text: "text-health-warning",
    bg: "bg-health-warning/12",
    border: "border-health-warning/35",
    cssVar: "var(--health-warning)",
  },
  critical: {
    label: "Critical",
    icon: OctagonAlert,
    text: "text-health-critical",
    bg: "bg-health-critical/12",
    border: "border-health-critical/35",
    cssVar: "var(--health-critical)",
  },
};

const SEVERITY: Record<Severity, StatusMeta> = {
  info: {
    label: "Info",
    icon: Info,
    text: "text-severity-info",
    bg: "bg-severity-info/12",
    border: "border-severity-info/35",
    cssVar: "var(--severity-info)",
  },
  warning: {
    label: "Warning",
    icon: CircleAlert,
    text: "text-severity-warning",
    bg: "bg-severity-warning/12",
    border: "border-severity-warning/35",
    cssVar: "var(--severity-warning)",
  },
  critical: {
    label: "Critical",
    icon: OctagonAlert,
    text: "text-severity-critical",
    bg: "bg-severity-critical/12",
    border: "border-severity-critical/35",
    cssVar: "var(--severity-critical)",
  },
};

export function healthMeta(level: HealthLevel): StatusMeta {
  return HEALTH[level];
}

export function severityMeta(severity: Severity): StatusMeta {
  return SEVERITY[severity];
}

/** Mirrors `computeHealth`'s cutoffs so a bare score can be coloured consistently. */
export function healthLevelForScore(score: number): HealthLevel {
  if (score >= 90) return "excellent";
  if (score >= 70) return "good";
  if (score >= 50) return "warning";
  return "critical";
}

/** Sorts worst-first — the default order everywhere (UX principle 1: problems first). */
export const HEALTH_RANK: Record<HealthLevel, number> = {
  critical: 0,
  warning: 1,
  good: 2,
  excellent: 3,
};

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * Chart series colours, in fixed slot order. Never cycled: a chart that needs a
 * ninth series needs a different chart. Status colours are deliberately absent —
 * they are reserved so a series can never impersonate a state.
 */
export const SERIES = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;
