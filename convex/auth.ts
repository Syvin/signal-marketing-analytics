import Google, { type GoogleProfile } from "@auth/core/providers/google";
import { convexAuth } from "@convex-dev/auth/server";

import type { Id } from "./_generated/dataModel";
import { allowedEmails } from "./lib/env";

/**
 * Sign-in, and the one thing it has to get right: who is allowed in.
 *
 * Optic Engine could allow a whole email domain, because everyone at
 * `mediajel.com` worked there. This dashboard's audience is a handful of people
 * on gmail.com, where a domain allowlist would admit the entire internet. So the
 * allowlist is exact addresses, set via `ALLOWED_EMAILS`.
 *
 * An empty allowlist **rejects everyone**. That is deliberate: the failure mode
 * of "unset variable means allow all" is a public dashboard of a real business's
 * lead flow and revenue, and an app should not be one forgotten environment
 * variable away from that.
 *
 * Sign-in asks for no Google API scopes at all. The data pipeline reads Google
 * with its own service credential (`GOOGLE_REFRESH_TOKEN`), so what a person can
 * see here is not a function of their personal Google grants — unlike Optic
 * Engine, where per-user GA access WAS the visibility model. One business, one
 * dataset, one question at the door: are you on the list.
 */

type GoogleClaims = {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
};

type SignInProfile = {
  id: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  image?: string;
};

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Google<GoogleProfile>({
      authorization: { params: { scope: "openid email profile" } },
      profile(claims: GoogleClaims): SignInProfile {
        return {
          id: claims.sub,
          email: claims.email,
          emailVerified: claims.email_verified === true,
          ...(claims.name !== undefined ? { name: claims.name } : {}),
          ...(claims.picture !== undefined ? { image: claims.picture } : {}),
        };
      },
    }),
  ],
  callbacks: {
    /**
     * The only point every sign-in must pass through. Throwing here aborts the
     * whole mutation, so a rejected attempt leaves no user, account or session
     * row behind.
     */
    async createOrUpdateUser(ctx, args) {
      const { profile } = args;
      const email = profile.email;
      if (email === undefined) {
        throw new Error(
          "Google did not return an email address; sign-in rejected.",
        );
      }
      // An unverified claim cannot prove the person controls that address, and
      // the allowlist is a claim about addresses.
      if (profile.emailVerified !== true) {
        throw new Error(
          `Google reports ${email} as unverified; sign-in rejected.`,
        );
      }

      const allowed = allowedEmails();
      if (allowed.length === 0) {
        throw new Error(
          "No ALLOWED_EMAILS are configured, so nobody can sign in. Set it with: npx convex env set ALLOWED_EMAILS you@example.com",
        );
      }
      if (!allowed.includes(email.toLowerCase())) {
        throw new Error(`Sign-in rejected: ${email} is not on the allowlist.`);
      }

      const name = typeof profile.name === "string" ? profile.name : undefined;
      const image =
        typeof profile.image === "string" ? profile.image : undefined;
      const fields = {
        email,
        emailVerificationTime: Date.now(),
        ...(name !== undefined ? { name } : {}),
        ...(image !== undefined ? { image } : {}),
      };

      let userId: Id<"users">;
      if (args.existingUserId !== null) {
        await ctx.db.patch(args.existingUserId, fields);
        userId = args.existingUserId;
      } else {
        userId = await ctx.db.insert("users", fields);
      }
      return userId;
    },
  },
});
