/**
 * `exactOptionalPropertyTypes` is on, which means `{ caption: undefined }` is a
 * type error where the field is declared `caption?: string`. That is the right
 * setting — it is what makes "absent" and "present but undefined" distinct — but
 * it turns every optional field built from an API response into a conditional
 * spread.
 *
 * These two helpers are that conditional spread, named once.
 *
 * The return type is `Partial<Record<K, T>>` and that is load-bearing. The
 * obvious signature — `Record<K, T> | Record<string, never>` — is more precise
 * and catastrophic in practice: spreading N of those into one object literal
 * makes TypeScript infer a union of 2^N shapes, so a row with nine optional
 * metrics becomes a 512-member union that Convex then propagates to every caller.
 * `Partial` collapses it to the one shape everybody actually wants.
 */

export function defined<K extends string, T>(
  key: K,
  value: T | undefined | null,
): Partial<Record<K, T>> {
  return value === undefined || value === null
    ? {}
    : ({ [key]: value } as Record<K, T>);
}

/** Drops Convex's system fields and the sync bookkeeping from a row before it is returned. */
export function stripInternals<T extends { _creationTime: number; fetchedAt: number }>(
  row: T,
): Omit<T, "_creationTime" | "fetchedAt"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- rest-destructure is the idiom for omitting keys
  const { _creationTime, fetchedAt, ...rest } = row;
  return rest;
}
