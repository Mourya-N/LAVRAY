# LAVRAY Browser — Package Contents and Distribution Audit

- **Timestamp (UTC):** `2026-12-27T17:36:43Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Baseline HEAD:** `08228044cc77c24a06b9a725c0998a13effa5820`
- **Inspected Artifact:** `/Users/mouuuryan/LAVRAY/release/mac-arm64/LAVRAY Browser.app`
  - **Artifact Timestamp (UTC):** `2026-12-27T18:23:44.854312+00:00` (fresh rebuild via `./node_modules/.bin/electron-builder --dir`)
  - **`app.asar` Size:** `55M` (`57,316,952` bytes; down from `79M` in the Dec 22 baseline)
  - **Status:** **Fresh & Verified (Unsigned Local Build)** — includes `HEAD 0822804` security fixes and `package.json` `build.files` exclusions; passed isolated packaged launch smoke test (`PACKAGED_SMOKE_PASS`).

---

## 1. Raw `app.asar` Inspection Results (Rebuilt Dec 27 Artifact vs Dec 22 Baseline)

Inspected directly by parsing the binary pickle/JSON header of `Contents/Resources/app.asar` with Python:

| Check | Dec 22 Baseline | Dec 27 Rebuild | Assessment |
|---|---|---|---|
| Total archived entries | `5,822` files | `5,813` files (`-9`) | `PASS` |
| Top-level entries | `['assets', 'dist', 'node_modules', 'package.json']` | `['assets', 'dist', 'node_modules', 'package.json']` | `PASS` |
| `dist/` top-level directories | `['backend', 'e2e', 'main', 'preload', 'renderer']` | `['backend', 'main', 'preload', 'renderer']` | `FIXED AND VERIFIED` |
| `dist/e2e/` files shipped | `9` files | `0` files (`[]`) | `FIXED AND VERIFIED` |
| `dist/**/*.map` source maps | `8` files | `0` files (`[]`) | `FIXED AND VERIFIED` |
| `dist/phase*-runner.cjs` / `career-bundle.cjs` | absent | `0` files (`[]`) | `PASS` |
| Remaining `.map` files in `node_modules/` | `2,092` (of `2,100` total) | `2,092` files | `OPEN` (optional cleanup) |
| Sensitive files (`.env`, `.pem`, `.key`, `.p12`, `.conf`) | `0` files (`[]`) | `0` files (`[]`) | `PASS` |
| Dev/build dependencies in `app.asar/node_modules` | `0` | `0` (`electron-builder`, `vitest`, `esbuild`, `typescript`, `cross-spawn`, `tar`, `postcss`, `tailwindcss`, `autoprefixer`, `vite` all absent) | `PASS` |
| Required production dependencies present | all `True` | `linkedom`, `htmlparser2`, `domutils`, `better-sqlite3`, `zod`, `pg`, `ioredis`, `cron-parser` all `True` | `PASS` |
| Packaged binary launch smoke test | not run | `PACKAGED_SMOKE_PASS` (`app.asar/dist/renderer/index.html` + `about:blank` via CDP `--remote-debugging-port=9234` in isolated temp profile) | `PASS` |

---

## 2. Unpacked Native Binaries (`app.asar.unpacked`)

Eight cross-platform `better-sqlite3` `.node` prebuilds were unpacked into the macOS ARM64 app bundle:

- `node_modules/better-sqlite3/prebuilds/darwin-arm64.node` *(needed on Apple Silicon)*
- `node_modules/better-sqlite3/prebuilds/darwin-x64.node`
- `node_modules/better-sqlite3/prebuilds/linux-arm64.node`
- `node_modules/better-sqlite3/prebuilds/linux-x64.node`
- `node_modules/better-sqlite3/prebuilds/linuxmusl-arm64.node`
- `node_modules/better-sqlite3/prebuilds/linuxmusl-x64.node`
- `node_modules/better-sqlite3/prebuilds/win32-arm64.node`
- `node_modules/better-sqlite3/prebuilds/win32-x64.node`

**Finding (`OPEN`, low/optimization):** Shipping non-host ELF/PE binaries inside a macOS `.app` increases bundle size and adds extra binaries for macOS code signing/notarization scanners to inspect. Restricting `asarUnpack` or pruning non-`darwin-arm64` prebuilds per target architecture is recommended before public release.

---

## 3. Remediation Applied (`package.json`)

Status: **`FIXED AND VERIFIED`** — both `package.json` exclusions and the rebuilt `release/mac-arm64/LAVRAY Browser.app` (`app.asar` `55M`, `0` `dist/e2e/` files, `0` `dist/**/*.map` files, `PACKAGED_SMOKE_PASS`) have been verified.

```diff
     "files": [
       "dist/**/*",
+      "!dist/e2e/**/*",
+      "!dist/e2e",
+      "!dist/phase*-runner.cjs",
+      "!dist/career-bundle.cjs",
+      "!dist/**/*.map",
       "assets/**/*",
       "package.json"
     ],
```

Note: `node_modules/**/*.map` is still unaffected by `!dist/**/*.map`; if you want zero `.map` files anywhere in `app.asar`, additionally add `!node_modules/**/*.map` when rebuilding.

---

## 4. Required Rebuild Verification Checklist

After signing credentials are configured (or for a fresh local unsigned beta build):

1. Run `npm run package` (or `npm run dist` when signing).
2. Re-parse `release/mac-arm64/LAVRAY Browser.app/Contents/Resources/app.asar` header and verify:
   - `dist/e2e` is **absent**.
   - `dist/**/*.map` count is **`0`**.
   - `dist/phase*-runner.cjs` and `dist/career-bundle.cjs` are **absent**.
   - `0` `.env`/`.pem`/`.key`/`.p12`/`.conf` files exist.
   - `0` dev dependencies exist.
3. Verify the freshly packaged app launches cleanly via `npm run test:launch`.
