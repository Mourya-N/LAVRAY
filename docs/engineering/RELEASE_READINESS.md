# LAVRAY Release Readiness

- **Controlled Local Beta:** **GO** (unsigned local macOS ARM64 build, zero known production vulnerabilities, full unit & backup/recovery qualification).
- **Public Beta:** **NO-GO (`BLOCKED`)** — pending Apple Developer ID signing/notarization/Gatekeeper, production HTTPS update hosting & offline Ed25519 keys, and live PostgreSQL 16 GitHub Actions CI verification.
- **Production:** **NO-GO (`BLOCKED`)** — pending all Public Beta gates plus native Intel macOS / Windows x64 / Linux x64 runtime testing and live WireGuard / privileged macOS PF enforcement.

## Platform Summary

| Platform | Arch | Packaging | Runtime | Signing |
| --- | --- | --- | --- | --- |
| macOS | `arm64` | PASS (`release/mac-arm64/LAVRAY Browser.app`) | PASS (local M4 16 GiB) | BLOCKED (ad-hoc) |
| macOS | `x64` | PASS (`release/mac/LAVRAY Browser.app`) | NOT TESTED | BLOCKED (ad-hoc) |
| Windows | `x64` | Configured (`nsis`) | NOT TESTED | NOT TESTED |
| Linux | `x64` | Configured (`AppImage`) | NOT TESTED | NOT TESTED |
