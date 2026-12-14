import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * UX principle 2 — zero dead ends. Every empty state names the reason it is empty
 * AND the next action. "No data" on its own is a dead end; "Discovery hasn't run
 * yet → Run discovery" is a path forward.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?:
    | { label: string; onClick: () => void; pending?: boolean | undefined }
    | undefined;
  className?: string | undefined;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center",
        className,
      )}
    >
      <div className="bg-muted text-muted-foreground rounded-full p-3">
        <Icon className="size-5" aria-hidden />
      </div>
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        <p className="text-muted-foreground mx-auto max-w-md text-sm">{description}</p>
      </div>
      {action ? (
        <Button size="sm" onClick={action.onClick} disabled={action.pending}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}
