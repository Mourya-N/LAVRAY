# LAVRAY Public Launch Checklist (Desktop Application)

- [x] Electron security boundaries verified (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, IPC validation, `[SEC-1..5]` live E2E)
- [x] **`[FULLSCREEN]` root-caused & fixed (`37/37 PASSED × 5/5 consecutive` real macOS GUI E2E runs)**
- [x] HAYA streamlined to `ASK` (clean ChatGPT/Gemini UX) and `AGENT`
- [x] Live `haya-v2:latest` acceptance **`7/7` PASSED** (`67/67` unit files, `298/298` tests, `0` skipped)
- [x] `css-what@8.1.0` & `cron-parser@5.12.0` patched (`critical: 0`, `moderate: 0`)
- [x] O(n) HTML nesting-depth (`128`), tag-count (`50,000`), and 2 MB UTF-8 byte guards implemented & tested
- [x] Local FTS5 search qualified (`1.43–3.66 ms` at 100k history / 10k bookmarks; `ndcgAt10: 0.9888`)
- [x] Unsigned ARM64 bundle present (`release/mac-arm64/LAVRAY Browser.app`)
- [ ] Monitor/resolve upstream `linkedom@0.18.15` → `htmlparser2@10.1.0` → `domutils@3.2.2` (`3` high advisories)
- [ ] Qualify `tests/integration/postgres-account.integration.test.ts` on live PostgreSQL 16 (Docker/CI)
- [ ] Install Apple Developer ID Application certificate (`0 valid identities found`)
- [ ] Complete Apple notarization, stapling, and Gatekeeper verification
- [ ] Configure & verify signed HTTPS auto-update feed, upgrade, and rollback
