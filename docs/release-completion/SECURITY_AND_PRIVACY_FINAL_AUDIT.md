# Security and Privacy Final Audit

- **Evaluated Baseline Commit:** `e2f3946d346903463233c58de8b1897a32b9b3ea` (`main`)
- **Production Runtime Audit (`npm audit --omit=dev`):** **0 vulnerabilities** (`critical: 0, high: 0, moderate: 0, low: 0`)
- **Full Audit (`npm audit`):** 1 newly disclosed **dev-only** high advisory:
  - Package: `js-yaml@4.3.2`
  - Advisory: `GHSA-2xrw-5p2q-h55j` (Uncontrolled Resource Consumption, CWE-400/CWE-407, CVSS 7.5, fixed in `>=4.3.3`)
  - Dependency path: `electron-builder@26.18.0` → `app-builder-lib@26.18.0` / `builder-util@26.16.0` / `dmg-builder@26.18.0` → `js-yaml@4.3.2`
  - Runtime exposure: **None** (build-time packaging dependency only; not shipped inside `app.asar`).
  - Tracking: Upgrade/override `js-yaml` to `>=4.3.3` in a dedicated dependency maintenance commit.
- **SBOM:** [sbom.json](file:///Users/mouuuryan/LAVRAY/docs/release-completion/sbom.json) (CycloneDX 1.5, 533 total components, 60 production components).
- **Checksums:** [SHA256SUMS.txt](file:///Users/mouuuryan/LAVRAY/docs/release-completion/SHA256SUMS.txt).

## Key Security Controls Verified

- **Auto-Updater Trust Boundary:** `SecureUpdater` enforces Ed25519 manifest signatures, HTTPS-only URLs, private/loopback SSRF blocking, redirect re-validation, channel/platform/arch matching, semver downgrade prevention, SHA-512 verification, and archive magic-byte checks (19/19 tests pass).
- **Browser & HAYA Safety:** Existing unit suite (`74/74` files, `357/357` tests) passed including security remediation, injection guards, Ask/Agent authorization boundaries, and live `haya-v2:latest` confirmation checks (`BT-02`).
- **Privacy Posture:** Local-first storage (`lavray.db`), local Ollama inference (`127.0.0.1:11434`), BYO-configuration WireGuard VPN. No hidden telemetry endpoints added.
