/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as alerts from "../alerts.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as health from "../health.js";
import type * as http from "../http.js";
import type * as leads from "../leads.js";
import type * as lib_anomalies from "../lib/anomalies.js";
import type * as lib_attribution from "../lib/attribution.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_deltas from "../lib/deltas.js";
import type * as lib_env from "../lib/env.js";
import type * as lib_fetchJson from "../lib/fetchJson.js";
import type * as lib_funnel from "../lib/funnel.js";
import type * as lib_ga4 from "../lib/ga4.js";
import type * as lib_gbp from "../lib/gbp.js";
import type * as lib_ghl from "../lib/ghl.js";
import type * as lib_googleAuth from "../lib/googleAuth.js";
import type * as lib_gsc from "../lib/gsc.js";
import type * as lib_meta from "../lib/meta.js";
import type * as lib_optional from "../lib/optional.js";
import type * as profile from "../profile.js";
import type * as social from "../social.js";
import type * as sync from "../sync.js";
import type * as syncRuns from "../syncRuns.js";
import type * as website from "../website.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  alerts: typeof alerts;
  auth: typeof auth;
  crons: typeof crons;
  dashboard: typeof dashboard;
  health: typeof health;
  http: typeof http;
  leads: typeof leads;
  "lib/anomalies": typeof lib_anomalies;
  "lib/attribution": typeof lib_attribution;
  "lib/dates": typeof lib_dates;
  "lib/deltas": typeof lib_deltas;
  "lib/env": typeof lib_env;
  "lib/fetchJson": typeof lib_fetchJson;
  "lib/funnel": typeof lib_funnel;
  "lib/ga4": typeof lib_ga4;
  "lib/gbp": typeof lib_gbp;
  "lib/ghl": typeof lib_ghl;
  "lib/googleAuth": typeof lib_googleAuth;
  "lib/gsc": typeof lib_gsc;
  "lib/meta": typeof lib_meta;
  "lib/optional": typeof lib_optional;
  profile: typeof profile;
  social: typeof social;
  sync: typeof sync;
  syncRuns: typeof syncRuns;
  website: typeof website;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
