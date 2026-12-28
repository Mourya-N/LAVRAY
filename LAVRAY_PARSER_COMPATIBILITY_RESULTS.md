# LAVRAY Browser — Production Parser Compatibility Results (`linkedom@0.18.15` + `htmlparser2@12.0.0` + `domutils@4.1.2`)

- **Timestamp (UTC):** `2026-12-28T17:54:46Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main` · **HEAD:** `b966d1efadfd7235098534a395f47bdc17c1250f`
- **Status:** **`PASS`**

---

## 1. Exact `linkedom` → `htmlparser2` Callback Audit

Inspected `node_modules/linkedom/cjs/shared/parse-from-string.js` lines 50–125 directly. `linkedom` imports **only** `Parser` from `htmlparser2` and invokes:

- Callbacks: `onprocessinginstruction`, `onopentag`, `oncomment`, `ontext`, `oncdatastart`, `oncdataend`, `onclosetag`
- Options: `{ lowerCaseAttributeNames: false, decodeEntities: true, xmlMode: !isHTML }`
- Stream methods: `content.write(markupLanguage)` and `content.end()`

Direct runtime probe against installed `htmlparser2@12.0.0` under Node `v22.24.0` LTS verified **every single callback, option, HTML entity decode, astral emoji, XML CDATA section, and case-preserved attribute name** (`ALL_CONSUMER_API_PROBES_PASS`).

---

## 2. Application & Packaged Verification

| Check | Result | Status |
|---|---|---|
| Existing `security-remediation.test.ts` (empty, malformed, >2 MB, >250 nesting, Unicode >2 MB UTF-8, tag-flood >50k, Devanagari/CJK/Arabic/astral Unicode, SVG/script/template/javascript: sanitization) | Passed inside `72/72` (`334/334` tests) | **`PASS`** |
| Existing `master-security-audit.test.ts`, `independent-adversarial-fuzz.test.ts`, `search-pipeline-comprehensive.test.ts`, `citation-integrity.test.ts` | Passed inside `72/72` (`334/334` tests) | **`PASS`** |
| Packaged `app.asar` versions (`linkedom`, `htmlparser2`, `domutils`) | `0.18.15` / `12.0.0` / `4.1.2` (`nestedDomutilsInAsar: false`) | **`PASS`** |
| Packaged `linkedom` + SVG namespace + `@mozilla/readability` + Unicode (`नमस्ते 日本語 🚀`) | `PACKAGED_PRECOMMIT_RUNTIME_PASS` (`electronNode: '24.19.0', arch: 'arm64'`) | **`PASS`** |
| Existing bounds (`2 MB`, `50,000` tags, `128` depth) & `sanitizeReaderHtml()` | Retained intact (not weakened) | **`PASS`** |
