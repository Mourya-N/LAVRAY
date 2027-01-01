# LAVRAY Security Audit

**Baseline Commit:** `5ad46cb91c834fc68a6d987900db8b077c0eeeac`

## 1. Production Dependency Audit (`npm audit --omit=dev`)
- **Critical:** `0`
- **High:** `3` (`domutils`, `htmlparser2`, `linkedom`) — all `fixAvailable`
- **Moderate:** `2` (`cron-parser`, `css-what`) — all `fixAvailable`
- **Low / Info:** `0`
- **Total:** `5`

> Note: Automated `npm audit fix --force` was intentionally NOT run blindly to avoid unverified breaking changes.

## 2. Live Website Security Headers (`https://lavray.pages.dev/`)
- `HTTP/2 200` (Cloudflare)
- `strict-transport-security: max-age=31536000; includeSubDomains` ✅
- `content-security-policy: default-src 'self'; script-src 'self'; ... frame-ancestors 'none'; base-uri 'self'; form-action 'self'` ✅
- `permissions-policy: camera=(), microphone=(), geolocation=()` ✅
- `referrer-policy: strict-origin-when-cross-origin` ✅
- `x-content-type-options: nosniff` ✅
- `x-frame-options: DENY` ✅

## 3. Application Runtime Security Boundaries
- `ASK` mode strictly enforces read-only tool access; `sensitive` / `external_consequential` / `irreversible_high_impact` actions ALWAYS require explicit user confirmation even in `AGENT` mode.
- Verified across Phase 28–34 runtime boundary suites (path traversal, malicious URL schemes, forged evidence, cross-task isolation, ASK-mode mutation blocking) — **`0`** unauthorized consequential actions executed.
