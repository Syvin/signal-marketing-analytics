import {
  Bell,
  Globe,
  LayoutDashboard,
  MapPin,
  Settings,
  Share2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";

type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean };

/**
 * The order is the funnel's order: where people see the business, then what they
 * do about it, then who became a customer. Someone reading top to bottom walks
 * the same path the overview draws left to right.
 */
const SOURCES: readonly NavItem[] = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/social", label: "Social", icon: Share2 },
  { to: "/profile", label: "Business Profile", icon: MapPin },
  { to: "/website", label: "Website", icon: Globe },
  { to: "/leads", label: "Leads", icon: Users },
];

const SYSTEM: readonly NavItem[] = [
  { to: "/alerts", label: "Alerts", icon: Bell },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function AppSidebar({ unreadAlerts }: { unreadAlerts: number }) {
  const { pathname } = useLocation();

  const renderGroup = (label: string, items: readonly NavItem[]) => (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => {
            const active =
              item.end === true ? pathname === item.to : pathname.startsWith(item.to);
            return (
              <SidebarMenuItem key={item.to}>
                <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                  <NavLink to={item.to} end={item.end ?? false}>
                    <item.icon aria-hidden />
                    <span>{item.label}</span>
                  </NavLink>
                </SidebarMenuButton>
                {item.to === "/alerts" && unreadAlerts > 0 ? (
                  <SidebarMenuBadge className="text-severity-critical">
                    {unreadAlerts > 99 ? "99+" : unreadAlerts}
                  </SidebarMenuBadge>
                ) : null}
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <div className="bg-primary/15 text-primary flex size-8 shrink-0 items-center justify-center rounded-md">
            <svg viewBox="0 0 32 32" className="size-4" aria-hidden>
              <path
                d="M6 21.5 L11.5 14 L16 18 L21 8.5 L26 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="grid text-left leading-tight group-data-[collapsible=icon]:hidden">
            <span className="truncate text-sm font-semibold">Signal</span>
            <span className="text-muted-foreground truncate text-xs">
              Example Painting Co.
            </span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        {renderGroup("Funnel", SOURCES)}
        {renderGroup("System", SYSTEM)}
      </SidebarContent>

      <SidebarFooter>
        <SidebarRail />
      </SidebarFooter>
    </Sidebar>
  );
}
