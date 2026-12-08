#!/usr/bin/env bash
# Production-like run: legacy hand-made tables + data exist BEFORE migrations (db-test/prod-drift.sql).
# Applies every migration, checks the data survived, then re-applies the stage-14 migration (idempotent).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_TEST_PRESEED="$ROOT/db-test/prod-drift.sql" DB_TEST_ONLY="$ROOT/db-test/drift-check.sql" \
DB_TEST_REAPPLY="$ROOT/supabase/migrations/20261208150000_baseline_drift_tables_and_conventions.sql" \
  bash "$ROOT/db-test/run.sh"
