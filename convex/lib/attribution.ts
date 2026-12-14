/**
 * Mapping a GoHighLevel contact onto a marketing channel.
 *
 * The problem this solves is specific and real. Leads arrive in the business's CRM
 * carrying whatever string the thing that created them felt like using: a
 * Facebook lead form writes "FMM Facebook Lead Form", the website writes a form
 * name, a missed call writes nothing at all and leaves only an attribution
 * record with `medium: "other"`. Counting those raw strings gives a chart with
 * one bar per integration rather than one per channel.
 *
 * Two rules govern what follows:
 *
 *  1. **Map, never overwrite.** `channel` is derived; the original `source`
 *     string is stored beside it untouched. Nothing here loses information.
 *  2. **An unrecognised source keeps its own name.** It does NOT fall into
 *     "Other". A new integration should appear in the chart as itself and be
 *     noticed — a bucket labelled "Other" that quietly swallows a third of the
 *     month's leads is how attribution stops being trusted.
 *
 * Everything below is a pure function of the contact fields, so the mapping can
 * be tested against real strings without touching the API.
 */

/** The stable vocabulary. Anything not matched keeps its source string instead. */
export const CHANNELS = [
  "Facebook",
  "Instagram",
  "Google Business Profile",
  "Organic search",
  "Website form",
  "Phone call",
  "Referral",
  "Yelp",
  "Nextdoor",
  "Lead marketplace",
  "Manual entry",
  "Unattributed",
] as const;

export type Channel = (typeof CHANNELS)[number];

export type AttributionInput = {
  readonly source: string | null | undefined;
  readonly medium: string | null | undefined;
  readonly utmSource: string | null | undefined;
  readonly sessionSource: string | null | undefined;
};

type Rule = { readonly channel: Channel; readonly test: RegExp };

/**
 * Order matters: the first match wins, so the specific patterns come before the
 * general ones. "facebook lead form" must be tested before a bare "form".
 */
const RULES: readonly Rule[] = [
  { channel: "Instagram", test: /\binstagram\b|\big\s*lead\b/i },
  { channel: "Facebook", test: /\bfacebook\b|\bfb\b|\bmeta\b|\bmessenger\b/i },
  {
    channel: "Google Business Profile",
    test: /google\s*(my\s*)?business|\bgmb\b|\bgbp\b|business\s*profile|google\s*maps/i,
  },
  {
    channel: "Organic search",
    test: /organic|google\s*search|\bseo\b|\bbing\b/i,
  },
  { channel: "Yelp", test: /\byelp\b/i },
  { channel: "Nextdoor", test: /\bnextdoor\b/i },
  {
    channel: "Lead marketplace",
    test: /\bangi\b|home\s*advisor|homeadvisor|thumbtack|\bporch\b|networx|modernize/i,
  },
  {
    channel: "Referral",
    test: /referr?al|word\s*of\s*mouth|\bfriend\b|neighbou?r/i,
  },
  {
    channel: "Phone call",
    test: /\bcall\b|\bphone\b|\binbound\b|missed\s*call|\bsms\b|\btext\b/i,
  },
  {
    channel: "Website form",
    test: /\bform\b|\bwebsite\b|\bweb\b|contact\s*us|\bquote\b|\bfunnel\b|landing/i,
  },
  { channel: "Manual entry", test: /manual|\bimport|bulk|csv|admin/i },
];

/**
 * Values that are GoHighLevel's own vocabulary for "we do not know", not names of
 * anywhere a customer came from.
 *
 * Without this list, rule 2 backfires: a contact whose only attribution is
 * `utmSessionSource: "Third Party"` would keep that string as its channel, and
 * the leads chart would grow a bar called "Third Party" that looks like a real
 * source and is actually the absence of one. Rule 2 exists so a NEW integration
 * is visible — not so that a placeholder is promoted to a channel.
 */
const PLACEHOLDERS =
  /^(other|unknown|none|null|direct|third\s*party|not\s*set|n\/a|zapier|api|integration|referral\s*\(unknown\))$/i;

export function isPlaceholder(value: string): boolean {
  return PLACEHOLDERS.test(value.trim());
}

function matchChannel(value: string): Channel | null {
  for (const rule of RULES) {
    if (rule.test.test(value)) return rule.channel;
  }
  return null;
}

/** Collapses the whitespace and case noise that hand-entered sources carry. */
export function normaliseSource(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * Resolve a contact to a channel.
 *
 * The fields are tried most-trustworthy first: the explicit source string, then
 * the UTM source, then the session source, then the medium. `medium` is last
 * because GoHighLevel writes plumbing values there — "zapier" describes how the
 * lead was delivered, not where the customer came from, and treating it as a
 * channel would create a "Zapier" bar that no marketing decision can act on.
 */
export function resolveChannel(input: AttributionInput): string {
  const candidates = [input.source, input.utmSource, input.sessionSource]
    .map((value) => (typeof value === "string" ? normaliseSource(value) : ""))
    .filter((value) => value.length > 0);

  for (const candidate of candidates) {
    const matched = matchChannel(candidate);
    if (matched !== null) return matched;
  }

  const medium =
    typeof input.medium === "string" ? normaliseSource(input.medium) : "";
  // Deliberately narrow: only media that genuinely name a channel are read here.
  if (
    medium.length > 0 &&
    !/^(zapier|api|other|third\s*party|integration)$/i.test(medium)
  ) {
    const matched = matchChannel(medium);
    if (matched !== null) return matched;
  }

  // Rule 2: an unrecognised source keeps its own name so it is visible — but a
  // placeholder is not a source, and promoting one would invent a channel.
  const first = candidates.find((candidate) => !isPlaceholder(candidate));
  if (first !== undefined) return first;

  // Nothing at all — a call or a walk-in typed straight into the CRM. Naming that
  // honestly is more useful than assigning it to a channel it may not belong to.
  return "Unattributed";
}

/** True for channels this app can corroborate against a platform's own numbers. */
export function isPaidOrSocial(channel: string): boolean {
  return channel === "Facebook" || channel === "Instagram";
}

/** Fixed display order, so the legend does not reshuffle when volumes move. */
const ORDER = new Map<string, number>(
  CHANNELS.map((channel, index) => [channel, index]),
);

export function compareChannels(a: string, b: string): number {
  const rankA = ORDER.get(a) ?? ORDER.size;
  const rankB = ORDER.get(b) ?? ORDER.size;
  return rankA === rankB ? a.localeCompare(b) : rankA - rankB;
}
