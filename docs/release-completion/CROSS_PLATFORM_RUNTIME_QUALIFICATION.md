# Cross-Platform Runtime Qualification

| Platform | Arch | Packaging | Runtime Execution | Signing | Status |
| --- | --- | --- | --- | --- | --- |
| macOS (Apple Silicon) | `arm64` | PASS (`release/mac-arm64/LAVRAY Browser.app`, `Mach-O 64-bit executable arm64`) | PASS (live app running on M4 16 GiB, unit & integration tests executed) | BLOCKED (ad-hoc only) | Controlled Local Beta PASS; Public/Prod BLOCKED |
| macOS (Intel) | `x64` | PASS (`release/mac/LAVRAY Browser.app`, `Mach-O 64-bit executable x86_64`) | NOT TESTED (no Intel Mac runner) | BLOCKED (ad-hoc only) | NOT TESTED |
| Windows | `x64` | Configured (`nsis` target in `package.json`) | NOT TESTED (no Windows host) | NOT TESTED | NOT TESTED |
| Linux | `x64` | Configured (`AppImage` target in `package.json`) | NOT TESTED (no Linux desktop host; CI unit target is `ubuntu-latest`) | NOT TESTED | NOT TESTED |

## Architecture Integrity Notes

- `build.mac.files` keeps only the matching `darwin-${arch}.node` native prebuild for `better-sqlite3`.
- Verified with `file` on both `release/mac-arm64/` (`arm64`) and `release/mac/` (`x86_64`).
