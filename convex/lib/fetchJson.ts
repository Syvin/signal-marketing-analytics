import type { z } from "zod";

/**
 * The boundary every external call crosses.
 *
 * Two things are non-negotiable here and both are about what happens when a
 * remote API misbehaves rather than when it works:
 *
 *  - **Nothing untyped gets past this file.** Every response is zod-parsed, so a
 *    field that changes shape fails loudly at the boundary with the path that
 *    changed, instead of becoming `undefined` and quietly writing zeros into a
 *    chart three modules later.
 *  - **Error text is preserved and truncated.** Google returns HTML error pages,
 *    Meta returns a nested `error` object, GoHighLevel returns a bare string. All
 *    three end up in a `syncRuns` row that a human reads at 7am, so the first 500
 *    characters of whatever came back is worth more than a tidied message.
 */

export class ApiError extends Error {
  readonly endpoint: string;
  readonly status: number;
  readonly body: string;

  constructor(endpoint: string, status: number, body: string) {
    super(`${endpoint} failed [${status}]: ${body.slice(0, 500)}`);
    this.name = "ApiError";
    this.endpoint = endpoint;
    this.status = status;
    this.body = body;
  }

  /**
   * Distinguishes "your credential is dead" from "the service is having a
   * moment", which are the two cases that need different human responses.
   */
  get isAuthFailure(): boolean {
    return this.status === 401 || this.status === 403;
  }

  get isRateLimit(): boolean {
    return this.status === 429;
  }
}

export class ShapeError extends Error {
  constructor(endpoint: string, detail: string) {
    super(`${endpoint} returned an unexpected shape: ${detail}`);
    this.name = "ShapeError";
  }
}

export function parseOrThrow<S extends z.ZodType>(
  schema: S,
  payload: unknown,
  endpoint: string,
): z.infer<S> {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new ShapeError(endpoint, result.error.message);
  }
  return result.data;
}

export function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

async function readBody(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "<body could not be read>";
  }
}

export type RequestOptions = {
  readonly method?: "GET" | "POST";
  readonly headers?: Record<string, string>;
  readonly body?: unknown;
  /**
   * Retries on 429 and 5xx only. Never on 4xx: a bad request repeated is still a
   * bad request, and retrying an auth failure just burns the rate limit that the
   * next working credential will need.
   */
  readonly retries?: number;
};

const RETRY_BASE_MS = 400;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function requestJson<S extends z.ZodType>(
  url: string,
  schema: S,
  endpoint: string,
  options: RequestOptions = {},
): Promise<z.infer<S>> {
  const retries = options.retries ?? 2;
  const method = options.method ?? "GET";

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...options.headers,
  };
  const init: RequestInit = { method, headers };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, init);
    } catch (error) {
      // A network-level failure is worth one more try; a persistent one is real.
      lastError = error;
      if (attempt === retries) break;
      await sleep(RETRY_BASE_MS * 2 ** attempt);
      continue;
    }

    if (!response.ok) {
      const body = await readBody(response);
      const apiError = new ApiError(endpoint, response.status, body);
      const retriable = apiError.isRateLimit || response.status >= 500;
      if (!retriable || attempt === retries) throw apiError;
      lastError = apiError;
      await sleep(RETRY_BASE_MS * 2 ** attempt);
      continue;
    }

    const text = await readBody(response);
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new ShapeError(
        endpoint,
        `body was not JSON: ${text.slice(0, 200)}`,
      );
    }
    return parseOrThrow(schema, payload, endpoint);
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`${endpoint} failed after ${retries + 1} attempts`);
}

/** Query-string builder that drops undefined values rather than serialising "undefined". */
export function query(
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    search.set(key, String(value));
  }
  const rendered = search.toString();
  return rendered === "" ? "" : `?${rendered}`;
}
