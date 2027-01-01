# PostgreSQL 16 CI Qualification

- **Timestamp (UTC):** `2027-01-01T07:38:53Z`
- **Repository:** `/Users/mouuuryan/LAVRAY` · **HEAD:** `9a8a195210d107aa0bbaf65424b2b315d24bd453`
- **Status:** **`BLOCKED`** (local `DOCKER:DOWN` and `NO_GH` — cannot start local Postgres container or fetch remote GitHub Actions logs from this shell).

---

## What Is Verified (`PASS`)

- `.github/workflows/ci.yml` (`verify-and-postgres` on `ubuntu-latest`) provisions `postgres:16-alpine` with health check (`pg_isready`), polls `pg_isready` up to 30 × 1s, sets `REQUIRE_POSTGRES: '1'`, and runs `tests/integration/postgres-account.integration.test.ts` with `--reporter=verbose`.
- `tests/integration/postgres-account.integration.test.ts` fails loudly (`Error: REQUIRE_POSTGRES is set, but DATABASE_URL is missing or empty...`, exit `1`) instead of silently skipping when `REQUIRE_POSTGRES=1` is set.
- Commit `1e164c6` fixed the Linux `ubuntu-latest` CI blocker in `tests/unit/vpn-pf-lifecycle.test.ts` (verified `9/9` passed locally under stubbed `process.platform = 'linux'`).
- Skipped PostgreSQL tests are **never** counted as passed.

## Exact Commands to Complete Qualification

```bash
# Option A — Local Docker
docker run --rm -d --name lavray-pg-test \
  -e POSTGRES_USER=lavray -e POSTGRES_PASSWORD=lavray_test_password -e POSTGRES_DB=lavray_test \
  -p 5432:5432 postgres:16-alpine

DATABASE_URL="postgresql://lavray:lavray_test_password@localhost:5432/lavray_test" \
REQUIRE_POSTGRES=1 \
ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron ./node_modules/vitest/vitest.mjs \
  run --reporter=verbose tests/integration/postgres-account.integration.test.ts

docker stop lavray-pg-test
```

Option B — Open GitHub Actions → `LAVRAY CI` → latest `verify-and-postgres` run on `main` (`9a8a195` or later) and retain the green log confirming `1 passed (1)` for `postgres-account.integration.test.ts`.
