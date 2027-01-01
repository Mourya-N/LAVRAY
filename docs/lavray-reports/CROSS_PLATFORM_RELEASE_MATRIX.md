# Cross-Platform Release Matrix

- **Timestamp (UTC):** `2027-01-01T07:38:53Z`
- **Repository:** `/Users/mouuuryan/LAVRAY` · **HEAD:** `9a8a195210d107aa0bbaf65424b2b315d24bd453`
- **Build Runtime:** Node.js **`v22.24.0` LTS** / npm **`10.9.9`** / Electron **`42.11.18`**

---

| Platform / Target | Configured in `package.json`? | Packaging | Native Binary Verified | Runtime Launch | Signing / Notarization |
|---|---|---|---|---|---|
| **macOS Apple Silicon (`darwin-arm64`)** | Yes (`dmg`) | **`PASS`** (`release/mac-arm64/`, `340M`, `app.asar` `35,259,439` B, `3,629` entries, `0` `.map`, `0` `dist/e2e`) | **`PASS`** (`Mach-O 64-bit executable arm64`, only `darwin-arm64.node`) | **`PASS`** (lifecycle + IPC) | **`BLOCKED`** |
| **macOS Intel (`darwin-x64`)** | Yes (`dmg`) | **`PASS`** (`release/mac/`, `345M`, `app.asar` `35,259,435` B, `3,629` entries, `0` `.map`, `0` `dist/e2e`) | **`PASS`** (`Mach-O 64-bit executable x86_64`, only `darwin-x64.node`) | **`NOT TESTED`** | **`BLOCKED`** |
| **Windows (`win32-x64` / `arm64`)** | Yes (`nsis`) | **`NOT TESTED`** | **`NOT TESTED`** | **`NOT TESTED`** | **`BLOCKED`** |
| **Linux (`AppImage`)** | Yes (`AppImage`) | **`NOT TESTED`** | **`NOT TESTED`** | **`NOT TESTED`** | **`NOT TESTED`** |

## Native Dependency Compilation Status

- Both macOS builds reused `better-sqlite3@13.2.0`'s shipped N-API prebuilds (`buildFromSource=false`).
- Host tools available: `/opt/homebrew/bin/python3`, `/usr/bin/clang`.
- Actual C++ source compilation fallback through `node-gyp@13.2.0`: **`NOT TESTED`**.
