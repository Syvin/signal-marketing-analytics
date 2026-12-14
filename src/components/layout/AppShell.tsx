import { Suspense } from "react";
import { Outlet } from "react-router-dom";
import { useQuery } from "convex/react";

import { api } from "@convex/_generated/api";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { StaleDataBanner } from "@/components/StaleDataBanner";
import { AppSidebar } from "./AppSidebar";
import { UserMenu } from "./UserMenu";

export function AppShell() {
  const unread = useQuery(api.alerts.unreadCount, {});

  return (
    <TooltipProvider delayDuration={200}>
      <SidebarProvider>
        <AppSidebar unreadAlerts={unread ?? 0} />
        <SidebarInset>
          <header className="bg-background/80 sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b px-4 backdrop-blur">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-1 h-4" />
            <div className="ml-auto flex items-center gap-2">
              <UserMenu />
            </div>
          </header>
          <main className="flex-1 space-y-6 p-4 md:p-6">
            <StaleDataBanner />
            {/* Skeletons, not spinners: the fallback mirrors the final layout. */}
            <Suspense fallback={<Skeleton className="h-64 w-full" />}>
              <Outlet />
            </Suspense>
          </main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
