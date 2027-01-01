# 14 — Final Acceptance Matrix

- **Candidate:** `7b4b637822e2b41f3f39149c1d5649432c01622d` + local Track A/B fixes (uncommitted)
- **Date:** `2027-01-01`

| Gate | Status | Evidence | Candidate | Remaining Work | Owner | Next Action | Release Impact |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Clean Install (`npm ci`) | PASS | `CLEAN_NPM_CI:PASS` (scratch) | `7b4b637` + local | None | Local eng | None | Both |
| Dependency Security (full & prod) | PASS | `npm audit` & `--omit=dev`: `0` total vulns (`js-yaml@4.3.3`) | `7b4b637` + local | None | Local eng | None | Both |
| Typecheck & Production Build | PASS | Exit 0 (`vite build` 1.28s) | `7b4b637` + local | None | Local eng | None | Both |
| Full Unit + Live HAYA | PASS | `74/74` files, `360/360` tests, `0` skipped (`36.75s`) | `7b4b637` + local | None | Local eng | None | Both |
| Full Electron GUI E2E | PASS | `37/37 PASSED, 0 FAILED` (`24s`) | `7b4b637` + local | None | Local eng | None | Both |
| SecureUpdater Local Integration & IPC | PASS | `UpdaterService` wired in `index.ts` + 3 `handleTrusted` IPCs + `22/22` tests | `7b4b637` + local | Wire production `feedUrl`/keys | User / Hosting | Provision feed & keys | Both |
| SQLite Backup, Recovery & Integrity | PASS | `4/4` tests (WAL `.backup()`, FTS5, corruption restore, FK) | `7b4b637` + local | None | Local eng | None | Both |
| PostgreSQL 16 CI | BLOCKED | `.github/workflows/ci.yml` verified; `DOCKER:DOWN`, `NO_GH` | `7b4b637` + local | Real remote CI run | User / GitHub | Run GitHub Actions job | Both |
| Apple Signing, Notarization & Gatekeeper | BLOCKED | `0 valid identities found`; bundle is ad-hoc | `7b4b637` + local | Signed & notarized DMG | User / Apple | Provision Developer ID | Both |
| Production Update Hosting & Keys | BLOCKED | Local fixture server only; no CDN/keys | `7b4b637` + local | HTTPS CDN + Ed25519 keys | User / Hosting | Provision hosting & keys | Both |
| Cross-Platform Runtime (`x64`/`win`/`linux`) | NOT TESTED | Only macOS ARM64 host available | `7b4b637` + local | Native runtime runs | Platform runners | Run on target OS/arch | Production |
| Live WireGuard & Kernel PF | BLOCKED | No `.conf` endpoint; `SUDO_NOPASS:NO` | `7b4b637` + local | Live peer + PF test | User / Privileged host | Run authorized live test | Production |
| SBOM & Artifact Checksums | PASS | `sbom.json` (533 comps, 60 prod) + `SHA256SUMS.txt` | `7b4b637` + local | None | Local eng | None | Both |
