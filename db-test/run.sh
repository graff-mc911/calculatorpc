#!/usr/bin/env bash
# Throwaway Postgres: apply supabase shim + every migration in order, then run db-test/tests/*.sql.
# Usage: db-test/run.sh            (needs postgresql-16 binaries; never touches a real database)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$PGBIN/initdb" ] || { echo "Postgres server binaries not found (install postgresql-16)"; exit 2; }
DATA="$(mktemp -d)"
AS=()
PORT="${PGPORT_TEST:-54329}"
cleanup() { "${AS[@]}" "$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT

AS=()
if [ "$(id -u)" = 0 ]; then chown postgres "$DATA"; AS=(runuser -u postgres --); fi
"${AS[@]}" "$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"${AS[@]}" "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $DATA -c listen_addresses=''" -l "$DATA/log" start -w >/dev/null
PSQL=(psql -h "$DATA" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -f "$ROOT/db-test/supabase-shim.sql"
# optional: production-like objects that exist before any migration (see run-drift.sh)
[ -n "${DB_TEST_PRESEED:-}" ] && "${PSQL[@]}" -f "$DB_TEST_PRESEED"
fail=0
# Supabase records each migration by its numeric prefix; two files with one version break `db push` and preview branches.
dups=$(ls "$ROOT"/supabase/migrations/*.sql | xargs -n1 basename | sed 's/_.*//' | sort | uniq -d)
if [ -n "$dups" ]; then echo "MIGRATION FAIL: duplicate version(s): $dups"; fail=1; fi
for f in "$ROOT"/supabase/migrations/*.sql; do
  [ "$fail" = 0 ] || break
  if ! out=$("${PSQL[@]}" -f "$f" 2>&1); then
    echo "MIGRATION FAIL: $(basename "$f")"; echo "$out" | head -5; fail=1; break
  fi
done
[ "$fail" = 0 ] && echo "migrations: all $(ls "$ROOT"/supabase/migrations/*.sql | wc -l) applied"
# optional: apply one migration a second time to prove it is idempotent
if [ "$fail" = 0 ] && [ -n "${DB_TEST_REAPPLY:-}" ]; then
  if "${PSQL[@]}" -f "$DB_TEST_REAPPLY" >/dev/null 2>&1; then echo "re-applied $(basename "$DB_TEST_REAPPLY"): OK (idempotent)"
  else echo "RE-APPLY FAIL: $(basename "$DB_TEST_REAPPLY")"; fail=1; fi
fi

if [ "$fail" = 0 ]; then
  shopt -s nullglob
  TESTS=("$ROOT"/db-test/tests/*.sql)
  [ -n "${DB_TEST_ONLY:-}" ] && TESTS=("$DB_TEST_ONLY")
  for t in "${TESTS[@]}"; do
    if out=$("${PSQL[@]}" -f "$t" 2>&1); then echo "PASS $(basename "$t")"; echo "$out" | grep -oE 'NOTICE:  OK.*' | sed 's/NOTICE:  /  /' || true
    else echo "FAIL $(basename "$t")"; echo "$out" | tail -5; fail=1; fi
  done
fi
exit $fail
