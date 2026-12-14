import { useState } from "react";
import { useAuthActions } from "@convex-dev/auth/react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Sign-in is Google-only and allowlisted by exact email address.
 *
 * The rejection message is deliberately shown as-is rather than replaced with a
 * friendly generic. It is the only signal the person has about WHY they were
 * turned away — not on the list, unverified address, or no allowlist configured
 * at all — and all three need different responses.
 */
export function AuthPage() {
  const { signIn } = useAuthActions();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <div className="bg-primary/15 text-primary mx-auto flex size-10 items-center justify-center rounded-lg">
            <svg viewBox="0 0 32 32" className="size-5" aria-hidden>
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
          <CardTitle className="mt-3">Signal</CardTitle>
          <p className="text-muted-foreground text-sm">
            Marketing analytics for Example Painting Co.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button
            className="w-full"
            disabled={pending}
            onClick={() => {
              setPending(true);
              setError(null);
              void signIn("google").catch((cause: unknown) => {
                setError(cause instanceof Error ? cause.message : String(cause));
                setPending(false);
              });
            }}
          >
            {pending ? "Opening Google…" : "Sign in with Google"}
          </Button>
          {error === null ? (
            <p className="text-muted-foreground text-center text-xs">
              Access is limited to the addresses on the allowlist.
            </p>
          ) : (
            <p className="text-severity-critical text-center text-xs">{error}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
