/**
 * Stands in for `@convex-dev/auth/react` in the preview build.
 *
 * `src/main.tsx` is not used here, but `UserMenu` and `AuthPage` both call
 * `useAuthActions`, and lazily-loaded routes pull them in — so the module has to
 * exist and its hooks have to be callable. Signing out of a static preview has
 * nothing to sign out of, so it resolves and leaves the page where it is.
 */

import { useMemo, type ReactNode } from "react";

type AuthActions = {
  signIn: (provider?: string, params?: unknown) => Promise<{ signingIn: boolean }>;
  signOut: () => Promise<void>;
};

export function useAuthActions(): AuthActions {
  return useMemo(
    () => ({
      signIn: () => Promise.resolve({ signingIn: true }),
      signOut: () => Promise.resolve(),
    }),
    [],
  );
}

export function ConvexAuthProvider({ children }: { children?: ReactNode }): ReactNode {
  return children ?? null;
}

export function ConvexAuthNextjsProvider({ children }: { children?: ReactNode }): ReactNode {
  return children ?? null;
}

export function useAuthToken(): string | null {
  return "preview-token";
}

export { Authenticated, AuthLoading, Unauthenticated, useConvexAuth } from "./mockConvex";
