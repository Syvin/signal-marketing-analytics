import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";

import type { QueryCtx } from "./_generated/server";
import { query } from "./_generated/server";

/**
 * The trust boundary, in one function.
 *
 * Every public query in this app calls `assertSignedIn` first. Crons and syncs
 * call `internal*` functions, which a browser cannot reach at all — so the split
 * is structural rather than a check someone can forget to write: if a function is
 * reachable from the client it is in a file that imports this, and if it is not,
 * it is internal.
 */

export class NotSignedInError extends Error {
  constructor() {
    super("Not signed in.");
    this.name = "NotSignedInError";
  }
}

export async function assertSignedIn(ctx: QueryCtx): Promise<void> {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new NotSignedInError();
}

export const me = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      email: v.optional(v.string()),
      name: v.optional(v.string()),
      image: v.optional(v.string()),
    }),
  ),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const user = await ctx.db.get(userId);
    if (user === null) return null;
    return {
      ...(user.email !== undefined ? { email: user.email } : {}),
      ...(user.name !== undefined ? { name: user.name } : {}),
      ...(user.image !== undefined ? { image: user.image } : {}),
    };
  },
});
