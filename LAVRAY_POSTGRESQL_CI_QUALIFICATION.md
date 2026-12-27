# LAVRAY PostgreSQL 16 & CI Qualification

- **CI workflow:** [.github/workflows/ci.yml](file:///Users/mouuuryan/LAVRAY/.github/workflows/ci.yml) defines `verify-and-postgres` on `ubuntu-latest` with a live `postgres:16-alpine` service container and health check (`pg_isready`), running `tests/integration/postgres-account.integration.test.ts`.
- **Local Docker status:** `/Applications/Docker.app` installed, daemon **`DOCKER_DOWN`** (intentionally not launched alongside loaded 9.5 GB MLX model on 16 GB M4).
- **Remote `gh` CLI:** **`NO_GH`** (unavailable locally; cannot inspect remote CI run logs from this shell).
- **Integration test results:** **`4` passed, `1` skipped (`19 passed | 1 skipped` = `20` tests)**.
- **Qualification status:** **`BLOCKED — EXTERNAL REQUIREMENT`** (do not mark PostgreSQL qualified until a live PostgreSQL 16 run passes in CI or local Docker).
