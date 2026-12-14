/**
 * A drop-in replacement for `convex/react`, used only by the preview build.
 *
 * `vite.preview.config.ts` aliases `convex/react` here, so every component in
 * `src/` keeps its real imports and none of them has to know it is being fed
 * sample data. The contract this file has to honour is small but exact:
 *
 *  - `useQuery(ref, args)` returns data immediately, or `undefined` when `args`
 *    is the string `"skip"` — the pages branch on `undefined` to show skeletons,
 *    and several of them skip a query until a prior one resolves.
 *  - the auth gates render as "signed in", so `App` mounts the dashboard routes
 *    rather than the login screen.
 *  - `useMutation` and `useAction` hand back async functions. Dismissing an
 *    alert genuinely mutates the in-memory store and re-renders, because a
 *    button that does nothing reads as a bug in a preview.
 */

import { useCallback, useSyncExternalStore, type ReactNode } from "react";

import * as mock from "./mockData";

/* ------------------------------------------------- a tiny reactive store */

const listeners = new Set<() => void>();
let version = 0;
let alerts: mock.Alert[] = [...mock.initialAlerts];

function bump(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): number {
  return version;
}

/* ------------------------------------------------------- query resolution */

type Args = Record<string, unknown>;

function num(args: Args, key: string, fallback: number): number {
  const value = args[key];
  return typeof value === "number" ? value : fallback;
}

function str(args: Args, key: string, fallback: string): string {
  const value = args[key];
  return typeof value === "string" ? value : fallback;
}

function resolve(name: string, args: Args): unknown {
  switch (name) {
    case "access.me":
      return mock.me;

    case "alerts.list": {
      const includeRead = args["includeRead"] === true;
      const rows = includeRead ? alerts : alerts.filter((a) => a.readAt === undefined);
      return [...rows].sort((a, b) => b.createdAt - a.createdAt);
    }
    case "alerts.unreadCount":
      return alerts.filter((a) => a.readAt === undefined).length;

    case "dashboard.overview":
      return mock.overview(typeof args["days"] === "number" ? args["days"] : undefined);
    case "dashboard.status":
      return mock.dashboardStatus;

    case "health.freshnessReport":
      return mock.freshnessReport;

    case "leads.outcomes":
      return mock.outcomes(
        str(args, "start", mock.addDays(mock.YESTERDAY, -27)),
        str(args, "end", mock.YESTERDAY),
      );
    case "leads.pipeline":
      return mock.pipeline;
    case "leads.recent":
      return mock.leads.slice(0, num(args, "limit", 50));
    case "leads.dailyByChannel": {
      const start = str(args, "start", mock.addDays(mock.YESTERDAY, -27));
      const end = str(args, "end", mock.YESTERDAY);
      return mock.eachDay(start, end).flatMap((date) =>
        mock.leadCountsByChannel(date, date).map((row) => ({ date, ...row })),
      );
    }
    case "leads.dailyTotals": {
      const days = num(args, "days", 28);
      const start = mock.addDays(mock.YESTERDAY, -(days - 1));
      return mock.eachDay(start, mock.YESTERDAY).map((date) => ({
        date,
        value: mock.leadsBetween(date, date).length,
      }));
    }

    case "profile.daily":
      return mock.gbpDaily(
        str(args, "start", mock.addDays(mock.YESTERDAY, -27)),
        str(args, "end", mock.YESTERDAY),
      );
    case "profile.recentReviews":
      return mock.reviews.slice(0, num(args, "limit", 12));
    case "profile.reviewSummary":
      return mock.reviewSummary;

    case "social.daily":
      return mock.socialDaily(
        str(args, "start", mock.addDays(mock.YESTERDAY, -27)),
        str(args, "end", mock.YESTERDAY),
      );
    case "social.topPosts": {
      const since = mock.addDays(mock.YESTERDAY, -num(args, "sinceDays", 60));
      const sinceMs = Date.parse(`${since}T00:00:00Z`);
      return mock.socialPosts
        .filter((post) => post.publishedAt >= sinceMs)
        .slice(0, num(args, "limit", 24));
    }

    case "syncRuns.latestBySource":
      return mock.latestRunBySource;
    case "syncRuns.recent":
      return mock.recentRuns.slice(0, num(args, "limit", 40));

    case "website.channels":
      return mock.siteChannels(
        str(args, "start", mock.addDays(mock.YESTERDAY, -27)),
        str(args, "end", mock.YESTERDAY),
      );
    case "website.landingPages":
      return mock.landingPages.slice(0, num(args, "limit", 25));
    case "website.searchDaily":
      return mock.searchDaily(
        str(args, "start", mock.addDays(mock.YESTERDAY, -27)),
        str(args, "end", mock.YESTERDAY),
      );
    case "website.searchTerms":
      return mock.searchTerms(
        args["dimension"] === "page" ? "page" : "query",
        num(args, "limit", 25),
      );
    case "website.siteDaily":
      return mock.siteDaily(
        str(args, "start", mock.addDays(mock.YESTERDAY, -27)),
        str(args, "end", mock.YESTERDAY),
      );

    default:
      // Loud rather than silent: an unmocked query would otherwise render as a
      // permanent skeleton and look like a layout bug.
      console.warn(`[preview] no mock for "${name}" — returning null`);
      return null;
  }
}

function nameOf(fnRef: unknown): string {
  return typeof fnRef === "string" ? fnRef : String(fnRef);
}

/* ------------------------------------------------------------------ hooks */

export function useQuery(fnRef: unknown, args?: unknown): unknown {
  // Subscribed unconditionally so the hook order never changes when a query
  // flips between "skip" and real arguments.
  useSyncExternalStore(subscribe, snapshot, snapshot);
  if (args === "skip") return undefined;
  return resolve(nameOf(fnRef), (args ?? {}) as Args);
}

export function useMutation(fnRef: unknown): (args?: unknown) => Promise<unknown> {
  const name = nameOf(fnRef);
  return useCallback(
    (args?: unknown) => {
      const input = (args ?? {}) as Args;
      if (name === "alerts.dismiss") {
        const id = input["alertId"];
        alerts = alerts.map((alert) =>
          alert._id === id ? { ...alert, readAt: Date.now() } : alert,
        );
        bump();
        return Promise.resolve(null);
      }
      if (name === "alerts.dismissAll") {
        const unread = alerts.filter((alert) => alert.readAt === undefined).length;
        alerts = alerts.map((alert) =>
          alert.readAt === undefined ? { ...alert, readAt: Date.now() } : alert,
        );
        bump();
        return Promise.resolve(unread);
      }
      return Promise.resolve(null);
    },
    [name],
  );
}

export function useAction(fnRef: unknown): (args?: unknown) => Promise<unknown> {
  const name = nameOf(fnRef);
  return useCallback(
    (_args?: unknown) => {
      if (name === "sync.now") {
        return Promise.resolve({
          scheduled: ["crm", "google business profile", "website", "meta"],
        });
      }
      return Promise.resolve(null);
    },
    [name],
  );
}

export function usePaginatedQuery(): {
  results: never[];
  status: "Exhausted";
  isLoading: false;
  loadMore: () => void;
} {
  return {
    results: [],
    status: "Exhausted",
    isLoading: false,
    loadMore: () => undefined,
  };
}

export function useConvex(): ConvexReactClient {
  return sharedClient;
}

export function useConvexAuth(): { isLoading: boolean; isAuthenticated: boolean } {
  return { isLoading: false, isAuthenticated: true };
}

/* ------------------------------------------------------------ auth gates */

export function Authenticated({ children }: { children?: ReactNode }): ReactNode {
  return children ?? null;
}

export function Unauthenticated(_props: { children?: ReactNode }): null {
  return null;
}

export function AuthLoading(_props: { children?: ReactNode }): null {
  return null;
}

/* --------------------------------------------------------- client + providers */

export class ConvexReactClient {
  readonly address: string;

  constructor(address = "https://preview.invalid") {
    this.address = address;
  }

  setAuth(): void {
    /* no backend to authenticate against */
  }

  clearAuth(): void {
    /* no backend to authenticate against */
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}

const sharedClient = new ConvexReactClient();

export function ConvexProvider({ children }: { children?: ReactNode }): ReactNode {
  return children ?? null;
}

export const ConvexHttpClient = ConvexReactClient;
