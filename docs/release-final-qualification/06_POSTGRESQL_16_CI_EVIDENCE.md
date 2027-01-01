# 06 — PostgreSQL 16 CI Evidence

- **Status:** **BLOCKED**
- **Workflow:** `.github/workflows/ci.yml` (`postgres:16-alpine`, `pg_isready` health check + 30s loop, `REQUIRE_POSTGRES: '1'`, `ELECTRON_RUN_AS_NODE=1`)
- **Host Check:** `docker info` → `DOCKER:DOWN`; `command -v gh` → `NO_GH`.
- **Integration Run:** `tests/integration/postgres-account.integration.test.ts` skipped honestly (never substituted with SQLite or mocks).
- **Exact User Action to Close:** Run the `LAVRAY CI` workflow on GitHub Actions against `main` (or start Docker Desktop locally and run `postgres:16-alpine` with `REQUIRE_POSTGRES=1`), and archive the passing output.
