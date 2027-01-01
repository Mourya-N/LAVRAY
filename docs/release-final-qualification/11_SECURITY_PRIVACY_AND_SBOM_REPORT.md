# 11 — Security, Privacy, and SBOM Report

- **Production Audit (`npm audit --omit=dev`):** **`0` vulnerabilities**
- **Full Audit (`npm audit`):** **`0` vulnerabilities** (after `js-yaml@^4.3.3` patch override closing `GHSA-2xrw-5p2q-h55j`)
- **SBOM:** [sbom.json](file:///Users/mouuuryan/LAVRAY/docs/release-final-qualification/sbom.json) (CycloneDX 1.5, **533** total components, **60** production, `js-yaml: ['4.3.3']`)
- **Checksums:** [SHA256SUMS.txt](file:///Users/mouuuryan/LAVRAY/docs/release-final-qualification/SHA256SUMS.txt)
- **Live Security E2E:** `[SEC-1]` through `[SEC-5]` all passed in `npm run test:e2e` (`37/37`).
- **Updater Trust Boundary:** Main-process owned (`UpdaterService`); 3 parameterless `handleTrusted(...)` IPC channels (`UPDATER_STATUS`, `UPDATER_CHECK`, `UPDATER_CANCEL`); Ed25519 signature + `expiresAt` + `revokedKeyIds` + SHA-512 + SSRF/redirect guards.
- **Privacy Posture:** Local-first SQLite (`lavray.db`), local Ollama inference (`127.0.0.1:11434`), BYO WireGuard. No secret values included in any report.
