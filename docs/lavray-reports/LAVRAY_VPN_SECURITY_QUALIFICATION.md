# LAVRAY Browser — VPN Security Qualification Report

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Baseline HEAD:** `467b20dad1abc8494d7a5352aafb78e59f40ce45`

---

## 1. Security Verification Matrix

| Control | Verification Method | Result | Evidence |
|---|---|---|---|
| **Private key isolation** | Unit + Electron E2E | **PASS** | `PrivateKey` sealed in OS keychain-backed `SecretVault`; absent from SQLite `vpn.servers` JSON and renderer IPC payloads (`vpn-system.test.ts`, E2E `[VPN]`). |
| **Log & object secret redaction** | Unit | **PASS** | `redactSecrets()` and `redactObjectSecrets()` scrub WireGuard `PrivateKey` and `PresharedKey` values (`vpn-system.test.ts`). |
| **WireGuard hook injection rejection** | Unit + Electron E2E | **PASS** | `PostUp`, `PreUp`, `PostDown` shell hooks, zero keys, and malformed endpoints rejected over IPC (`E2E [VPN]` confirmed `Error: Directive "PostUp" is blocked for security`). |
| **Symlink escape protection** | Unit | **PASS** | `writeSecureFileNoFollow()` rejects symlink targets before writing `0600` runtime configs (`vpn-system.test.ts`). |
| **Fail-closed Kill Switch (browser layer)** | Unit + Electron E2E | **PASS** | Simulated unexpected drop blocked `https://example.com/` with `ERR_BLOCKED_BY_CLIENT` inside real Electron Chromium `WebContentsView`, and `recoverVpnNetwork()` restored traffic cleanly. |
| **macOS PF Kill Switch anchor rules** | Unit (rule generation) | **PASS** (generation only) | `generateMacOsPfAnchorRules()` emits `lo0` allow, `inet6` drop, endpoint UDP allow, tunnel allow, and default `block drop out all`. **Live `pfctl` load NOT executed** (no sudo/live WireGuard tunnel). |
| **Duplicate / concurrent connect guard** | Code + UI guard | **PASS** | `VpnPopover.tsx` uses `inFlightRef` + `disabled={busy || isTransitioning}` to suppress duplicate requests; `VpnService` serializes tunnel operations with `operationQueue` + `operationSeq`. |
| **Honest unconfigured / error states** | Unit + Electron E2E | **PASS** | Zero servers produce `configuration_required` (`NO_SERVERS_CONFIGURED`); OS permission denials map to `permission_required`; UI never renders `Connected` or fake IPs/latencies without verified tunnel state. |
| **Expired profile rejection** | Unit | **PASS** | Expired profiles are rejected by `VpnService.connect()` (`PROFILE_EXPIRED`) and excluded from connectable counts in `groupProfilesByCountry()`. |
| **No hostname-based country spoofing** | Unit | **PASS** | `vpn-locations.test.ts` confirms profiles with `countryCode: 'XX'` or `country: 'Unknown'` never infer country/flag from endpoint hostnames like `ch-zurich-01.example.com`. |
| **Accidental profile deletion prevention** | Code review | **PASS** | `VpnSettingsSection.tsx` now requires explicit inline `Confirm` / `Cancel` before calling `window.lavray.removeVpnServer()`. |
| **IPv6 exposure disclosure** | UI + Live probe | **PARTIAL / DISCLOSED** | `VpnPopover.tsx` explicitly warns when a connected profile lacks an IPv6 tunnel address under `system_default` IPv6 mode. Live host probe detected 2 non-tunnel global IPv6 addresses on `en0` (redacted). |
| **Remote website isolation** | Electron E2E | **PASS** | `[SEC-1]` verified remote pages in `WebContentsView` have zero access to `window.lavray` or Electron APIs. |
| **Live WireGuard tunnel / DNS / IPv6 leak test** | Live probe | **BLOCKED** | `node scripts/verify-vpn-live.mjs` returned `BLOCKED`: WireGuard CLI binaries are now installed (`/opt/homebrew/bin/wg`, `wg-quick`, `wireguard-go`), but no live `.conf` endpoint was supplied. |

---

## 2. Explicit Limitations & Residual Risks

1. **No hosted VPN network:** LAVRAY operates a BYO-configuration / self-hosted WireGuard model. Users must supply their own `.conf`, macOS System VPN service, or self-hosted LAVRAY Cloud VPN node.
2. **Real tunnel leak qualification blocked locally:** Real end-to-end DNS/IPv4/IPv6/WebRTC/sleep-wake/Wi-Fi-roam testing over an active WireGuard peer and `pfctl` system kill switch remains **BLOCKED** until `wireguard-tools` + `wireguard-go` and a live test endpoint `.conf` are provisioned on the host.
3. **Browser vs. System Kill Switch:** When `killSwitchMode` is `browser_only` (the default), Kill Switch blocks outbound traffic in LAVRAY Chromium sessions, not arbitrary external OS apps. System-wide PF enforcement requires macOS admin privileges and `browser_and_system_pf`.
4. **Unverified user-entered location metadata:** Because location flags/country names come from imported profile metadata (never from DNS/IP guessing), users are responsible for entering accurate `country` / `countryCode` metadata when importing custom `.conf` files.
5. **Pre-existing external blockers (unrelated to VPN UI):**
   - `postgres-account.integration.test.ts` skipped locally (`DOCKER_DOWN`).
   - macOS ARM64 distribution remains unsigned/un-notarized (no Developer ID identity installed).
   - 3 upstream high `npm audit` advisories (`linkedom` → `htmlparser2` → `domutils`) remain documented with O(n) pre-parse guards.

---

## 3. Qualification Verdict

- **VPN UX, Country Abstraction, Secret Isolation & Browser-Layer Security:** **QUALIFIED**
- **Real OS-Level WireGuard Tunnel & System Kill Switch Leak Testing:** **BLOCKED** (requires WireGuard CLI binaries + live test `.conf` peer)
