# LAVRAY Public Launch Checklist

- [x] `npm run typecheck` passed
- [x] `npm run build` passed (`1.15s` Vite build)
- [x] `67/67` unit suites passed (`298/298`, **`0` skipped**, incl. `7/7` live `haya-v2:latest`)
- [x] HAYA modes streamlined to `ASK` (clean ChatGPT/Gemini UX) and `AGENT`
- [x] `css-what@8.1.0` & `cron-parser@5.12.0` patched (`moderate: 2 → 0`)
- [x] Strict 2 MB HTML input bounds implemented & tested in `reader-extractor.ts` and `research-extractor.ts`
- [x] `tests/unit/security-remediation.test.ts` added and passing (`3/3`)
- [x] Live website `https://lavray.pages.dev/` serving HTTP/2 200 with strict security headers & approved tagline
- [ ] Resolve upstream `linkedom` / `htmlparser2` / `domutils@3.2.2` advisories (`3` high)
- [ ] Fix `robots.txt` & `sitemap.xml` in `Mourya-N/LR-Web` (`lavray.com` → `lavray.pages.dev`, remove `#fragments`)
- [ ] Resolve `[FULLSCREEN]` E2E in active foreground macOS Space (`36/37` → `37/37`, 5x consecutive)
- [ ] Qualify `tests/integration/postgres-account.integration.test.ts` on live PostgreSQL 16 (Docker/CI)
- [ ] Obtain Apple Developer ID certificate, notarize & staple ARM64 build (`0 valid identities found`)
- [ ] Configure & verify signed HTTPS auto-update feed and rollback
- [ ] Run Lighthouse CWV audit and submit corrected sitemap to Google Search Console / Bing Webmaster Tools
