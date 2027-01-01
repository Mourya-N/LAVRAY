# 09 — Cross-Platform Runtime Qualification

| Platform | Arch | Packaging | Runtime Qualification | Signing | Status |
| --- | --- | --- | --- | --- | --- |
| macOS (Apple Silicon) | `arm64` | PASS (`release/mac-arm64/LAVRAY Browser.app`) | PASS (37/37 E2E, 360/360 unit, live app on M4 16 GiB) | BLOCKED (ad-hoc) | Local Beta PASS / Public & Prod BLOCKED |
| macOS (Intel) | `x64` | PASS (`release/mac/LAVRAY Browser.app`) | NOT TESTED (no Intel Mac) | BLOCKED (ad-hoc) | NOT TESTED |
| Windows | `x64` | Configured (`nsis`) | NOT TESTED (no Windows runner) | NOT TESTED | NOT TESTED |
| Linux | `x64` | Configured (`AppImage`) | NOT TESTED (no Linux desktop runner) | NOT TESTED | NOT TESTED |

Do not advertise Windows, Linux, or Intel macOS runtime support until native runners execute install, launch, SQLite/FTS5, restart, upgrade, and uninstall checks.
