import { z } from "zod";

import { googleOAuth } from "./env";

/**
 * One Google access token, minted from one refresh token, shared by three APIs.
 *
 * Optic Engine needed two Google identities because it read a fleet it did not
 * own. This app reads one business that the person deploying it owns outright, so
 * there is exactly one identity, and the simplification is worth stating: one
 * consent screen, one token to rotate, one thing to fix when it breaks.
 *
 * Signed with nothing — no service account, no JWT, no `"use node"`. The refresh
 * token grant is a form POST, which keeps actions dependency-free and cold-start
 * free.
 */

export const SCOPES = [
  "https://www.googleapis.com/auth/business.manage",
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/webmasters.readonly",
] as const;

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const DEFAULT_LIFETIME_SECONDS = 3600;
/** Retire a cached token early so it cannot expire mid-request. */
const EXPIRY_SAFETY_SECONDS = 60;

export class GoogleAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

const tokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().optional(),
});

const errorResponse = z.object({
  error: z.string().optional(),
  error_description: z.string().optional(),
});

let cached: { token: string; expiresAt: number } | null = null;

/**
 * Convex reuses warm isolates, so a module-level cache genuinely saves a round
 * trip on every one of the day's fan-out calls.
 */
export async function getGoogleToken(): Promise<string> {
  if (cached !== null && cached.expiresAt > Date.now()) return cached.token;

  const { clientId, clientSecret, refreshToken } = googleOAuth();

  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  const raw = await response.text();
  if (!response.ok) {
    const parsed = errorResponse.safeParse(safeJson(raw));
    const detail = parsed.success
      ? (parsed.data.error_description ?? parsed.data.error ?? raw)
      : raw;
    // `invalid_grant` is by far the most common failure and the least
    // self-explanatory, so it gets the sentence that actually fixes it.
    const hint =
      parsed.success && parsed.data.error === "invalid_grant"
        ? " The refresh token has been revoked or expired — this happens automatically after 7 days if the OAuth consent screen is still in Testing. Publish the app, or re-run the consent flow in docs/SETUP.md."
        : "";
    throw new GoogleAuthError(
      `Google rejected the refresh token (HTTP ${response.status}): ${detail}.${hint}`,
    );
  }

  const parsed = tokenResponse.safeParse(safeJson(raw));
  if (!parsed.success) {
    throw new GoogleAuthError(
      `Google returned an unexpected token response: ${raw.slice(0, 200)}`,
    );
  }

  const lifetime = parsed.data.expires_in ?? DEFAULT_LIFETIME_SECONDS;
  const usableMs = Math.max(lifetime - EXPIRY_SAFETY_SECONDS, 0) * 1000;
  if (usableMs > 0) {
    cached = {
      token: parsed.data.access_token,
      expiresAt: Date.now() + usableMs,
    };
  }
  return parsed.data.access_token;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** Test seam — the cache is module state and would otherwise leak between tests. */
export function resetGoogleTokenCache(): void {
  cached = null;
}
