import { z } from "zod";

import { requestJson, query } from "./fetchJson";

/**
 * GoHighLevel — the CRM, and the only source here that counts actual customers
 * rather than impressions.
 *
 * Two API-specific things shape this file:
 *
 *  - **The `Version` header is mandatory.** Omitting it does not produce a
 *    helpful error; the request is rejected in a way that reads like an auth
 *    failure, which sends you off rotating a perfectly good token.
 *  - **Contacts page newest-first with a cursor, not an offset.** So a sync that
 *    wants "everything since Tuesday" walks pages until it reads a contact older
 *    than Tuesday and then stops. That is O(new contacts), not O(all 2,500), and
 *    it is why the daily sync is cheap enough to run every morning.
 */

const HOST = "https://services.leadconnectorhq.com";
const API_VERSION = "2021-07-28";

function headers(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Version: API_VERSION,
  };
}

/* -------------------------------------------------------------------- contacts */

const attribution = z.object({
  utmSessionSource: z.string().nullish(),
  utmSource: z.string().nullish(),
  medium: z.string().nullish(),
  campaign: z.string().nullish(),
  isFirst: z.boolean().optional(),
});

const contactSchema = z.object({
  id: z.string(),
  contactName: z.string().nullish(),
  firstNameRaw: z.string().nullish(),
  lastNameRaw: z.string().nullish(),
  email: z.string().nullish(),
  phone: z.string().nullish(),
  postalCode: z.string().nullish(),
  source: z.string().nullish(),
  dateAdded: z.string(),
  tags: z.array(z.string()).optional(),
  attributions: z.array(attribution).optional(),
});

const contactsResponse = z.object({
  contacts: z.array(contactSchema),
  meta: z
    .object({
      total: z.number().optional(),
      startAfter: z.number().nullish(),
      startAfterId: z.string().nullish(),
    })
    .optional(),
});

export type GhlContact = {
  readonly contactId: string;
  readonly createdAt: number;
  readonly name: string | undefined;
  readonly phone: string | undefined;
  readonly email: string | undefined;
  readonly postalCode: string | undefined;
  readonly source: string | undefined;
  readonly medium: string | undefined;
  readonly utmSource: string | undefined;
  readonly utmCampaign: string | undefined;
  readonly sessionSource: string | undefined;
  readonly tags: readonly string[];
};

const PAGE_SIZE = 100;
/** 100 pages x 100 contacts is a full backfill of a CRM this size, and a hard stop. */
const MAX_PAGES = 100;

function nullToUndefined(value: string | null | undefined): string | undefined {
  return value === null || value === undefined || value === ""
    ? undefined
    : value;
}

function toContact(raw: z.infer<typeof contactSchema>): GhlContact {
  // `isFirst` is the touch that brought them in. Later attributions describe how
  // they came back, which is a different question from where the lead came from.
  const attributions = raw.attributions ?? [];
  const first =
    attributions.find((entry) => entry.isFirst === true) ?? attributions[0];

  const composed =
    nullToUndefined(raw.contactName) ??
    [nullToUndefined(raw.firstNameRaw), nullToUndefined(raw.lastNameRaw)]
      .filter((part) => part !== undefined)
      .join(" ");

  return {
    contactId: raw.id,
    createdAt: Date.parse(raw.dateAdded),
    name: composed === "" ? undefined : composed,
    phone: nullToUndefined(raw.phone),
    email: nullToUndefined(raw.email),
    postalCode: nullToUndefined(raw.postalCode),
    source: nullToUndefined(raw.source),
    medium: nullToUndefined(first?.medium),
    utmSource: nullToUndefined(first?.utmSource),
    utmCampaign: nullToUndefined(first?.campaign),
    sessionSource: nullToUndefined(first?.utmSessionSource),
    tags: raw.tags ?? [],
  };
}

/**
 * Every contact created at or after `sinceMs`, newest first.
 *
 * Stops as soon as a page contains a contact older than the cutoff rather than
 * walking the whole CRM — the endpoint returns newest-first, so the first old
 * contact means everything after it is older too.
 */
export async function fetchContactsSince(
  token: string,
  locationId: string,
  sinceMs: number,
): Promise<GhlContact[]> {
  const collected: GhlContact[] = [];
  let startAfter: number | undefined;
  let startAfterId: string | undefined;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = `${HOST}/contacts/${query({
      locationId,
      limit: PAGE_SIZE,
      startAfter,
      startAfterId,
    })}`;

    const payload = await requestJson(url, contactsResponse, "GHL contacts", {
      headers: headers(token),
    });

    if (payload.contacts.length === 0) break;

    let reachedCutoff = false;
    for (const raw of payload.contacts) {
      const contact = toContact(raw);
      if (!Number.isFinite(contact.createdAt)) continue;
      if (contact.createdAt < sinceMs) {
        reachedCutoff = true;
        continue;
      }
      collected.push(contact);
    }
    if (reachedCutoff) break;

    const nextAfter = payload.meta?.startAfter;
    const nextId = payload.meta?.startAfterId;
    // No cursor means no further pages; without this the loop would re-request
    // page one until MAX_PAGES.
    if (
      nextAfter === null ||
      nextAfter === undefined ||
      nextId === null ||
      nextId === undefined
    ) {
      break;
    }
    startAfter = nextAfter;
    startAfterId = nextId;
  }

  return collected;
}

/* --------------------------------------------------------------- pipelines */

const pipelinesResponse = z.object({
  pipelines: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      stages: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          position: z.number().optional(),
        }),
      ),
    }),
  ),
});

export type GhlPipeline = {
  readonly id: string;
  readonly name: string;
  readonly stages: readonly { id: string; name: string; position: number }[];
};

export async function fetchPipelines(
  token: string,
  locationId: string,
): Promise<GhlPipeline[]> {
  const payload = await requestJson(
    `${HOST}/opportunities/pipelines${query({ locationId })}`,
    pipelinesResponse,
    "GHL pipelines",
    { headers: headers(token) },
  );

  return payload.pipelines.map((pipeline) => ({
    id: pipeline.id,
    name: pipeline.name,
    stages: pipeline.stages.map((stage, index) => ({
      id: stage.id,
      name: stage.name,
      position: stage.position ?? index,
    })),
  }));
}

/* ----------------------------------------------------------- opportunities */

const opportunitySchema = z.object({
  id: z.string(),
  name: z.string().nullish(),
  monetaryValue: z.number().nullish(),
  pipelineId: z.string(),
  pipelineStageId: z.string().nullish(),
  status: z.string(),
  createdAt: z.string().nullish(),
  updatedAt: z.string().nullish(),
  contact: z
    .object({ id: z.string().nullish(), name: z.string().nullish() })
    .nullish(),
});

const opportunitiesResponse = z.object({
  opportunities: z.array(opportunitySchema),
  meta: z
    .object({ total: z.number().optional(), nextPage: z.number().nullish() })
    .optional(),
});

export type OpportunityStatus = "open" | "won" | "lost" | "abandoned";

const STATUSES = new Set<OpportunityStatus>([
  "open",
  "won",
  "lost",
  "abandoned",
]);

function toStatus(raw: string): OpportunityStatus {
  const lowered = raw.toLowerCase();
  // An unknown status is treated as open rather than dropped: the opportunity
  // exists either way, and losing it would make the pipeline count disagree with
  // what the CRM shows on screen.
  return STATUSES.has(lowered as OpportunityStatus)
    ? (lowered as OpportunityStatus)
    : "open";
}

export type GhlOpportunity = {
  readonly opportunityId: string;
  readonly pipelineId: string;
  readonly stageId: string;
  readonly status: OpportunityStatus;
  readonly monetaryValue: number;
  readonly contactId: string | undefined;
  readonly contactName: string | undefined;
  readonly createdAt: number;
  readonly updatedAt: number;
};

const OPPORTUNITY_PAGE_SIZE = 100;
const MAX_OPPORTUNITY_PAGES = 50;

/** Every opportunity in the sub-account, across all pipelines and statuses. */
export async function fetchOpportunities(
  token: string,
  locationId: string,
): Promise<GhlOpportunity[]> {
  const collected: GhlOpportunity[] = [];

  for (let page = 1; page <= MAX_OPPORTUNITY_PAGES; page += 1) {
    const url = `${HOST}/opportunities/search${query({
      location_id: locationId,
      limit: OPPORTUNITY_PAGE_SIZE,
      page,
      status: "all",
    })}`;

    const payload = await requestJson(
      url,
      opportunitiesResponse,
      "GHL opportunities",
      {
        headers: headers(token),
      },
    );

    for (const raw of payload.opportunities) {
      const createdAt =
        raw.createdAt === null || raw.createdAt === undefined
          ? Number.NaN
          : Date.parse(raw.createdAt);
      const updatedAt =
        raw.updatedAt === null || raw.updatedAt === undefined
          ? createdAt
          : Date.parse(raw.updatedAt);
      if (!Number.isFinite(createdAt)) continue;

      collected.push({
        opportunityId: raw.id,
        pipelineId: raw.pipelineId,
        stageId: nullToUndefined(raw.pipelineStageId) ?? "",
        status: toStatus(raw.status),
        monetaryValue: raw.monetaryValue ?? 0,
        contactId: nullToUndefined(raw.contact?.id),
        contactName:
          nullToUndefined(raw.contact?.name) ?? nullToUndefined(raw.name),
        createdAt,
        updatedAt: Number.isFinite(updatedAt) ? updatedAt : createdAt,
      });
    }

    if (payload.opportunities.length < OPPORTUNITY_PAGE_SIZE) break;
  }

  return collected;
}

/**
 * Which stages count as "booked" in the funnel.
 *
 * Matched on stage NAME, not id, and deliberately so: the business's pipelines are edited
 * from the GoHighLevel UI, where adding a stage mints a new id. A rename is rare;
 * a new stage is not. Matching on text means the funnel keeps working when
 * someone reorganises a pipeline on a Tuesday afternoon, which they will.
 */
const BOOKED_PATTERNS = [
  /estimate\s*scheduled/i,
  /call\s*-\s*booked/i,
  /consultation\s*-\s*call\s*booked/i,
  /appointment/i,
  /project\s*scheduled/i,
  /proposal\s*sent/i,
];

export function isBookedStage(stageName: string): boolean {
  return BOOKED_PATTERNS.some((pattern) => pattern.test(stageName));
}
