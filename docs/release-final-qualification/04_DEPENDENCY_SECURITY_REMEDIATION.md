# 04 — Dependency Security Remediation

- **Candidate:** `7b4b637` + patch-level `js-yaml@^4.3.3` override
- **Status:** **PASS**

## Advisory Investigated & Closed

- **Package:** `js-yaml@4.3.2` (dev/build dependency only)
- **Advisory:** `GHSA-2xrw-5p2q-h55j` — Uncontrolled Resource Consumption (CWE-400/CWE-407, CVSS 7.5, fixed in `>=4.3.3`)
- **Upstream Consumers (verified via `npm explain js-yaml`):**
  - `app-builder-lib@26.18.0` (`js-yaml@"^4.1.0"`)
  - `builder-util@26.16.0` (`js-yaml@"^4.1.0"`)
  - `dmg-builder@26.18.0` (`js-yaml@"^4.1.0"`)
- **Latest `electron-builder`:** `26.18.0` (already installed)
- **Fix Applied:** Added `"js-yaml": "^4.3.3"` to `package.json` `overrides` (strict patch bump satisfying `^4.1.0`).

## Verification Results (Node `v22.24.0` LTS / npm `10.9.9`)

- `npm install`: `changed 1 package, and audited 484 packages in 867ms — found 0 vulnerabilities`
- `npm ls js-yaml --all`: all three consumers resolve cleanly to `js-yaml@4.3.3` (deduped)
- `npm audit`: **`{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}`**
- `npm audit --omit=dev`: **`{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}`**
- Clean scratch `npm ci --ignore-scripts`: **`CLEAN_NPM_CI:PASS`**
- `sbom.json` confirms `JS_YAML: ['4.3.3']`
