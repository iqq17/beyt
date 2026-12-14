#!/usr/bin/env sh
# Builds Beyt for Vercel using the Build Output API:
# the renter/admin web app as static files and the Express API as one function.
set -eu
OUT=.vercel/output
rm -rf "$OUT"
mkdir -p "$OUT/static" "$OUT/functions/api.func"

pnpm --filter @workspace/verified-egypt-homes run build
cp -R artifacts/verified-egypt-homes/dist/public/. "$OUT/static/"

VERCEL_FUNCTION_DIR="$PWD/$OUT/functions/api.func" NODE_ENV=production \
  pnpm --filter @workspace/api-server run build

cat > "$OUT/functions/api.func/.vc-config.json" <<'JSON'
{
  "runtime": "nodejs22.x",
  "handler": "vercel.mjs",
  "launcherType": "Nodejs",
  "shouldAddHelpers": false,
  "maxDuration": 60
}
JSON

cat > "$OUT/config.json" <<'JSON'
{
  "version": 3,
  "routes": [
    { "src": "^/api(/.*)?$", "dest": "/api" },
    { "handle": "filesystem" },
    { "src": "^/(.*)$", "dest": "/index.html" }
  ]
}
JSON
