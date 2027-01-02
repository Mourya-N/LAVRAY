# Final Release Candidate Audit

- **HEAD:** `067127e7d5ca83b3ec98097fe6e8f44f4db22f76` (`main...origin/main`) + uncommitted local additions
- **Date:** `2027-01-02`
- **Runtime:** Node.js `v22.24.0` LTS | npm `10.9.9` | Electron `42.11.18`

## Exact Sequential Verification Outputs (`UNIT_EXIT=0 INT_EXIT=0`)

| Check | Status | Exact Evidence |
| --- | --- | --- |
| `npm audit` (full) | **PASS** | `0` vulnerabilities |
| `npm audit --omit=dev` | **PASS** | `0` vulnerabilities |
| `npm run typecheck` | **PASS** | Exit `0` |
| `npm run build` | **PASS** | Exit `0` (`vite build` `1.30s`, `1,631` modules) |
| `git diff --check` | **PASS** | Clean |
| `npm run test:unit` | **PASS (with 7 skipped)** | **78/78 files passed; 380 passed \| 7 skipped (387)** (`7.37s`, `0` errors). The 7 skipped tests are live `haya-v2:latest` checks skipped because `OLLAMA:DOWN`. |
| `npm run test:integration` | **PASS (with 1 skipped)** | **4 passed \| 1 skipped (5)** files; **19 passed \| 1 skipped (20)** tests (`1.37s`; `postgres-account.integration.test.ts` skipped because `DOCKER:DOWN`). |
| Live Ollama `haya-v2:latest` | **BLOCKED (this run)** | `OLLAMA:DOWN` (`task-8227` was stopped externally before this run) |
| Live `claude` / `codex` CLI → MCP | **NOT TESTED** | `NO_CLAUDE_CLI`, `NO_CODEX_CLI` |
| PostgreSQL 16 live integration | **BLOCKED** | `DOCKER:DOWN`, `NO_GH` |
| Apple Developer ID signing / notarization / Gatekeeper | **BLOCKED** | `0 valid identities found` |
| GUI E2E | **NOT TESTED (this run)** | Prior baseline recorded `37/37` quiet foreground pass; skipped here to avoid launching extra GUI instances while auditing |
