#!/usr/bin/env bash
# RLS のテストを、使い捨ての PostgreSQL で実行する。
# 接続先は PGHOST、PGPORT、PGUSER、PGPASSWORD、PGDATABASE で指定する（CI では service コンテナ）。
set -euo pipefail
cd "$(dirname "$0")/.."

run() { psql -v ON_ERROR_STOP=1 -q -X -f "$1"; }

run supabase/tests/bootstrap.sql
for f in supabase/migrations/*.sql; do
  echo "migration: $f"
  run "$f"
done
for f in supabase/tests/rls/*.sql; do
  echo "test: $f"
  run "$f"
done
echo "OK: RLS のテストがすべて通りました"
