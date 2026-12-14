import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Authenticated, AuthLoading, Unauthenticated } from "convex/react";

import { Toaster } from "@/components/ui/sonner";
import { AppShell } from "@/components/layout/AppShell";
import { AuthPage } from "@/pages/AuthPage";
import { BootScreen } from "@/pages/BootScreen";
import { Overview } from "@/pages/Overview";
import { NotFound } from "@/pages/NotFound";

/**
 * Auth and Overview load eagerly — they are the first screen in each state, so
 * splitting them would only add a round trip in front of first paint. Everything
 * else is lazy, because the detail pages pull in recharts and the tables pull in
 * TanStack Table, neither of which belongs in the initial bundle.
 */
const SocialPage = lazy(() =>
  import("@/pages/SocialPage").then((m) => ({ default: m.SocialPage })),
);
const ProfilePage = lazy(() =>
  import("@/pages/ProfilePage").then((m) => ({ default: m.ProfilePage })),
);
const WebsitePage = lazy(() =>
  import("@/pages/WebsitePage").then((m) => ({ default: m.WebsitePage })),
);
const LeadsPage = lazy(() =>
  import("@/pages/LeadsPage").then((m) => ({ default: m.LeadsPage })),
);
const AlertsPage = lazy(() =>
  import("@/pages/AlertsPage").then((m) => ({ default: m.AlertsPage })),
);
const SettingsPage = lazy(() =>
  import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);

export default function App() {
  return (
    <>
      <AuthLoading>
        <BootScreen />
      </AuthLoading>

      <Unauthenticated>
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="*" element={<Navigate to="/auth" replace />} />
        </Routes>
      </Unauthenticated>

      <Authenticated>
        <Routes>
          <Route path="/auth" element={<Navigate to="/" replace />} />
          <Route element={<AppShell />}>
            <Route index element={<Overview />} />
            <Route path="/social" element={<SocialPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/website" element={<WebsitePage />} />
            <Route path="/leads" element={<LeadsPage />} />
            <Route path="/alerts" element={<AlertsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Authenticated>

      <Toaster position="bottom-right" closeButton richColors={false} />
    </>
  );
}
