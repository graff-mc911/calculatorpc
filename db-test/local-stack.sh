#!/usr/bin/env bash
# Real local Supabase (Postgres 17 + Auth + PostgREST + Storage in Docker) with every repo migration.
# For UI/API tests without mocks: e2e/local-mobile-flow.mjs, e2e/local-isolation.mjs.
# Never touches a hosted project: the stack lives in a temp folder, the repo gets no supabase/config.
#   db-test/local-stack.sh up     # start (first run pulls ~2 GB of images), prints API URL + anon key
#   db-test/local-stack.sh down   # stop and delete the local data
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="${MAISTRO_LOCAL_SUPABASE:-${TMPDIR:-/tmp}/maistro-local-supabase}"
CLI=(npx --yes supabase@3.7.0)
export SUPABASE_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
case "${1:-up}" in
  up)
    mkdir -p "$DIR" && cd "$DIR"
    [ -d supabase ] || "${CLI[@]}" init --yes >/dev/null
    mkdir -p supabase/migrations && rm -f supabase/migrations/*.sql
    cp "$ROOT"/supabase/migrations/*.sql supabase/migrations/
    "${CLI[@]}" start -x studio,imgproxy,logflare,vector,edge-runtime,supavisor,realtime,postgres-meta,mailpit
    "${CLI[@]}" status -o env | grep -E '^(API_URL|ANON_KEY)='
    echo "Build the app against it: VITE_SUPABASE_URL=<API_URL> VITE_SUPABASE_ANON_KEY=<ANON_KEY> npx vite build --outDir /tmp/dist-local"
    ;;
  down) cd "$DIR" && "${CLI[@]}" stop --no-backup ;;
  *) echo "usage: $0 up|down"; exit 2 ;;
esac
