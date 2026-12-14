# Setup

Signal reads five sources. Each one is optional — a source with no credentials
is skipped and shown as "not connected", never as zero.

## 1. Convex

```bash
npm install
npx convex dev --until-success   # provisions a deployment and writes .env.local
npx convex env set ALLOWED_EMAILS "you@example.com"
```

`ALLOWED_EMAILS` is an exact-address allowlist. Empty means nobody can sign in.

## 2. Google (Business Profile, GA4, Search Console)

One OAuth client and one refresh token cover all three.

1. In Google Cloud, enable the Business Profile Performance API, My Business
   Account Management API, Google Analytics Data API and Search Console API.
2. Create an OAuth client (Web application) and generate a refresh token with
   the scopes `business.manage`, `analytics.readonly` and `webmasters.readonly`
   (the OAuth Playground works).
3. Set:

```bash
npx convex env set GOOGLE_CLIENT_ID      ...
npx convex env set GOOGLE_CLIENT_SECRET  ...
npx convex env set GOOGLE_REFRESH_TOKEN  ...
npx convex env set GBP_ACCOUNT           accounts/<id>
npx convex env set GBP_LOCATION          locations/<id>
npx convex env set GA4_PROPERTY_ID       <numeric id>
npx convex env set GSC_SITE_URL          sc-domain:example.com
```

The Business Profile API needs an approved access application from Google
before its quota is above zero; until then that leg fails, which is expected.

## 3. Meta (Facebook + Instagram)

Create a System User token in Meta Business Manager (expiry: never) with
`pages_read_engagement`, `pages_show_list`, `read_insights`, `instagram_basic`
and `instagram_manage_insights`.

```bash
npx convex env set META_ACCESS_TOKEN ...
npx convex env set META_PAGE_ID      <page id>
npx convex env set META_IG_USER_ID   <instagram business account id>   # optional
```

## 4. GoHighLevel

Create a Private Integration in the sub-account with `contacts.readonly` and
`opportunities.readonly`.

```bash
npx convex env set GHL_API_TOKEN   ...
npx convex env set GHL_LOCATION_ID <location id>
```

`scripts/setup.sh` walks through the same steps interactively.
