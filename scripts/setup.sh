#!/usr/bin/env bash
# Signal — one-shot setup. Run this in Terminal on the Mac:
#     bash ~/Documents/arm-signal/scripts/setup.sh
#
# It logs in to Convex, provisions the deployment, sets every value that is
# already known, and prompts for the three tokens that only you can fetch.
# Tokens are read with `read -s`: they are never echoed, never written to a
# file, and never leave this terminal. Press Enter to skip any of them and run
# this script again later — it is safe to re-run as many times as you like.

set -u
cd "$(dirname "$0")/.." || exit 1

bold=$'\033[1m'; dim=$'\033[2m'; grn=$'\033[32m'; ylw=$'\033[33m'; off=$'\033[0m'
step() { printf '\n%s==> %s%s\n' "$bold" "$1" "$off"; }
ok()   { printf '%s  ok%s %s\n' "$grn" "$off" "$1"; }
note() { printf '%s  •%s %s\n' "$ylw" "$off" "$1"; }

if [ ! -d node_modules ]; then
  step "Installing dependencies"
  npm install || exit 1
fi

step "1/5  Convex login"
if npx convex login 2>&1 | grep -qi "already"; then
  ok "already logged in"
else
  ok "logged in"
fi

step "2/5  Provisioning the deployment"
npx convex dev --until-success || { echo "Provisioning failed — stopping."; exit 1; }
ok ".env.local written"

DEPLOY=""
[ -f .env.local ] && DEPLOY=$(grep -E '^CONVEX_DEPLOYMENT=' .env.local | cut -d= -f2- | tr -d '"' | sed 's/^dev://')
SITE=""
[ -f .env.local ] && SITE=$(grep -E '^VITE_CONVEX_URL=' .env.local | cut -d= -f2- | tr -d '"' | sed 's#\.cloud$#.site#')

step "3/5  Settings that are already known"
npx convex env set ALLOWED_EMAILS "you@example.com,teammate@example.com" && ok "ALLOWED_EMAILS"
npx convex env set GA4_PROPERTY_ID 123456789                                            && ok "GA4_PROPERTY_ID"
npx convex env set GSC_SITE_URL "https://example-painting.com/"                       && ok "GSC_SITE_URL  (trailing slash is load-bearing)"

step "4/5  Tokens — paste or press Enter to skip"
ask() { # ask VAR_NAME "prompt"
  local v="" ; printf '  %s: ' "$2" ; read -rs v ; printf '\n'
  if [ -n "$v" ]; then npx convex env set "$1" "$v" >/dev/null && ok "$1 set"; else note "$1 skipped"; fi
}
echo "${dim}  Nothing you type here is displayed, saved to disk, or visible to Claude.${off}"
ask GOOGLE_CLIENT_ID     "GOOGLE_CLIENT_ID      (Cloud console → Clients → 'Signal - data reads')"
ask GOOGLE_CLIENT_SECRET "GOOGLE_CLIENT_SECRET  (same page)"
ask GOOGLE_REFRESH_TOKEN "GOOGLE_REFRESH_TOKEN  (OAuth Playground, 3 scopes — see docs/SETUP.md)"
ask META_ACCESS_TOKEN    "META_ACCESS_TOKEN     (System User, expiry Never — see docs/SETUP.md)"
ask GHL_API_TOKEN        "GHL_API_TOKEN         (Private Integration, 2 read scopes — see docs/SETUP.md)"

step "5/5  What is left"
echo
if [ -n "$DEPLOY" ]; then
  printf '  Deployment name : %s%s%s\n' "$bold" "$DEPLOY" "$off"
  printf '  Auth redirect   : %s%s/api/auth/callback/google%s\n' "$bold" "${SITE:-https://$DEPLOY.convex.site}" "$off"
  echo
  echo "  Create a SECOND OAuth client (Web application) on the arm-signal project"
  echo "  with exactly that redirect URI, then:"
  echo "      npx convex env set AUTH_GOOGLE_ID     \"<client id>\""
  echo "      npx convex env set AUTH_GOOGLE_SECRET \"<client secret>\""
  echo
  echo "  Send the deployment name above to Claude and it can make that client for you."
fi
echo "  Then:  npm run dev     →  http://localhost:5173  →  Settings → Backfill history"
echo
npx convex env list 2>/dev/null | sed 's/=.*/= <set>/' | sed 's/^/  /'
echo
