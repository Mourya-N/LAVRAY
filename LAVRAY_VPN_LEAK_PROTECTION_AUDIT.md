# LAVRAY VPN — Leak Protection & Security Audit Report

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Branch:** `main`  
**Baseline HEAD:** `467b20dad1abc8494d7a5352aafb78e59f40ce45`

---

## 1. Threat Model

LAVRAY Browser protects against:
1. **Unexpected tunnel drop / route loss** leaking Chromium HTTP/HTTPS/WebSocket/subresource traffic outside the tunnel.
2. **DNS leaks** via unencrypted fallback resolvers or RFC1918 LAN router DNS bypassing a system PF Kill Switch.
3. **IPv6 leaks** when a host has global IPv6 connectivity (observed on this host's `en0`) but a WireGuard profile only routes IPv4.
4. **WebRTC ICE IP exposure** leaking local/public IPv4 or IPv6 addresses to page JavaScript.
5. **Secret leakage & injection** via WireGuard `PostUp`/`PreUp`/`PostDown` shell hooks, symlink escapes on `0600` temp configs, SQLite/renderer IPC exposure, or log dumps.
6. **Silent failure after crash or failed PF disarm**, causing the UI to falsely report protection as active or cleared.

---

## 2. Security Defects Found & Fixed in This Phase

| ID | Severity | Location | Root Cause | Fix Applied | Regression Test |
|---|---|---|---|---|---|
| **VPN-SEC-01** | **HIGH** | `src/main/vpn/leak-shield.ts` (`generateMacOsPfAnchorRules`) | Blanket `pass quick from any to {10/8, 172.16/12, 192.168/16}` rules preceded tunnel allowance and did **not** block port `53`/`853` DNS/DoT — matching this Mac's actual RFC1918 DNS resolver (`10.x.x.x`) and allowing DNS to bypass PF Kill Switch. | Reordered rules so `pass quick on lo0 all`, `pass quick on <safeIface> all`, and endpoint UDP come FIRST; added explicit `block drop out quick proto { tcp, udp } to { 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 } port { 53, 853 }` before RFC1918 LAN pass rules. | `vpn-leak-hardening.test.ts` (rule ordering verified) |
| **VPN-SEC-02** | **MEDIUM** | `src/main/vpn/leak-shield.ts` (`shouldBlockRequest`) | `allowedEndpointHost` was exempted from Chromium HTTP/HTTPS/WS Kill Switch blocking even though WireGuard uses raw kernel/userspace UDP, not browser HTTP requests. | Removed `allowedEndpointHost` exemption from `shouldBlockRequest()`. Only loopback (`127.0.0.1`, `localhost`, `::1`) and `allowedCloudHost` remain exempted. | `vpn-leak-hardening.test.ts` + real Electron Chromium probe (`endpointHostFetch: BLOCKED`) |
| **VPN-SEC-03** | **MEDIUM** | `src/main/vpn/macos-ne-adapter.ts` (`connect`, `pollHealth`) | Hardcoded `routeVerified: true` without verifying OS default routing via `/sbin/route`. | Wired `verifyDefaultRouteInterface(parsed.interfaceName, '1.1.1.1')` into both `connect()` and `pollHealth()`. | `typecheck`, `build` (live macOS VPN execution **BLOCKED** — 0 services configured) |
| **VPN-SEC-04** | **MEDIUM** | `src/main/vpn/vpn-service.ts` (`pollTunnelHealth`) | When a live interface stayed `alive: true` while `routeVerified === false` (e.g., default route overwritten after Wi-Fi roam), full-tunnel profiles stayed `connected` without engaging Kill Switch. | Engaged fail-closed Kill Switch and transition to `reconnecting`/`error` when `expectsFullTunnel && snap.routeVerified === false && killSwitchEnabled`. Split-tunnel profiles are unaffected. | `vpn-leak-hardening.test.ts` (both full-tunnel and split-tunnel cases) |
| **VPN-SEC-05** | **MEDIUM** | `src/main/vpn/leak-shield.ts` (`disarmMacOsPfAnchor`) | `finally { this.systemPfArmed = false; }` cleared `systemPfArmed` even when `sudo -n pfctl -F all` failed, masking potentially lingering kernel PF rules. | Only clear `systemPfArmed = false` when flush succeeded; otherwise re-probe kernel anchor state via `probeMacOsPfAnchor()`. | `typecheck`, `build` (live PF flush **BLOCKED** — requires elevated approval) |
| **VPN-SEC-06** | **HIGH (OPEN — Architectural)** | `src/main/vpn/leak-shield.ts` (`armMacOsPfAnchor`) + host `/etc/pf.conf` | Inspection of `/etc/pf.conf` revealed macOS default PF ruleset only evaluates `anchor "com.apple/*"`, NOT `anchor "com.lavray.vpn.killswitch"`. Loading rules into `com.lavray.vpn.killswitch` without attaching an anchor call rule leaves them **unevaluated by PF**, while `probeMacOsPfAnchor()` would falsely report `systemPfArmed: true`. Additionally, Apple's `/etc/pf.conf` specifies reference-counted `pfctl -E` / `-X` tokens rather than bare `pfctl -e`. | **Open — documented (not silently mutating `/etc/pf.conf`).** Do not rely on `browser_and_system_pf` for live OS-wide Kill Switch enforcement until anchor attachment + `pfctl -E/-X` token tracking are implemented and verified with live `pfctl` + `tcpdump`. | Host `/etc/pf.conf` inspected directly |

---

## 3. Browser Kill Switch — Real Electron Chromium Verification

Executed the **actual production `VpnLeakShield` class** inside real Electron Chromium (`BrowserWindow`, default session + ephemeral `lavray-private-*` session):

| Request Type / Scenario | Observed Result | Verdict |
|---|---|---|
| `mainFrame` navigation (`https://example.com/`) | `BLOCKED_ERR_BLOCKED_BY_CLIENT` | **PASS** |
| Private ephemeral session `mainFrame` (`https://example.com/`) | `BLOCKED_ERR_BLOCKED_BY_CLIENT` | **PASS** |
| `iframe` / `subFrame` (`https://example.com/frame`) | `BLOCKED_WEBREQUEST_SUBFRAME` (`ERR_BLOCKED_BY_CLIENT`) | **PASS** |
| `fetch('https://example.com/')` | `BLOCKED` | **PASS** |
| `fetch('https://198.51.100.42/')` (`allowedEndpointHost` bypass attempt) | `BLOCKED` | **PASS** |
| `fetch('http://[2606:4700:4700::1111]/')` (unrouted IPv6 literal) | `BLOCKED` | **PASS** |
| `XMLHttpRequest` (`https://example.com/xhr`) | `BLOCKED` | **PASS** |
| `Image` (`https://example.com/pixel.png`) | `BLOCKED` | **PASS** |
| `script` (`https://example.com/app.js`) | `BLOCKED` | **PASS** |
| `WebSocket` (`wss://example.com/ws`) | `BLOCKED` | **PASS** |
| Loopback (`http://127.0.0.1:<port>/`) | `ALLOWED` | **PASS** |
| Connected (no IPv6 tunnel) + `fetch('http://[2606:4700:4700::1111]/')` | `BLOCKED` | **PASS** |
| Total `webRequest` blocked events recorded | `11` (`default:xhr`, `default:image`, `default:script`, `default:webSocket`, `default:subFrame`, `default:mainFrame`, `private:mainFrame`) | **PASS** |
| Crash recovery lockdown across fresh `VpnService.init()` | Unit test: `CRASH_RECOVERY_LOCKED`, `trafficBlocked: true` | **PASS** |
| `adBlocker.attachToSession()` bypass when AdBlocker disabled | Verified `outboundRequestGuard` executes **before** AdBlocker enable check on `defaultSession`, tab sessions, and private sessions | **PASS** |

---

## 4. DNS, IPv6 & WebRTC Protection Verification

### DNS Protection
- **Browser HostResolver state machine (Unit — PASS):** `disconnected` → `automatic`; `connected` (`tunnel_and_doh`) → `secure` (DoH server set); `trafficBlocked` → `off` with `secureDnsServers: []` (no external pre-resolution during Kill Switch).
- **System DNS resolver check (`scutil --dns`):** 2 resolvers observed on this Mac (1 IPv6, 1 RFC1918 IPv4 — redacted).
- **Packet-level DNS leak test over live tunnel:** **BLOCKED** (no live WireGuard tunnel). `scutil --dns` output is NOT treated as proof of DNS packet routing.

### IPv6 Protection
- **Browser IPv6 literal blocking (Real Electron — PASS):** Both `http://[2606:4700:4700::1111]/` and `http://[::ffff:198.51.100.1]/` are blocked under `block_unrouted` when no IPv6 tunnel is present.
- **Host global IPv6 exposure:** 2 non-tunnel global IPv6 addresses observed on `en0` (redacted).
- **OS-level IPv6 leak test over live tunnel:** **BLOCKED** (no live IPv6 tunnel or PF anchor load).

### WebRTC Protection (Real Electron Chromium — Redacted Candidates)
Tested `new RTCPeerConnection({ iceServers: [] })` directly inside Electron Chromium (zero raw IPs recorded):

| Policy | ICE Candidates | Raw IPv4 Exposed | Raw IPv6 Exposed | Verdict |
|---|---|---|---|---|
| `disable_non_proxied_udp` (default) | `0` | `false` | `false` | **PASS** (host candidates) |
| `default_public_interface_only` | `0` | `false` | `false` | **PASS** (host candidates) |
| `default` (baseline) | `4` (`host`, `usesMdns: false`) | `true` (2) | `true` (2) | Baseline exposure confirmed |
| `default` clamped while `tunnelState: 'connected'` | Clamped to `default_public_interface_only` | — | — | **PASS** |

*Important scope note:* STUN/TURN `srflx`/`relay` leakage against an external STUN server over an active VPN tunnel remains **BLOCKED / UNQUALIFIED** until a live WireGuard peer is available.

---

## 5. macOS System-Wide PF Kill Switch

- **PF anchor rule generation & ordering (Unit):** **PASS** (hardened in `VPN-SEC-01` to block RFC1918 DNS/DoT ports `53`/`853` outside the tunnel interface).
- **Apple `/sbin/pfctl -n -f` syntax validation:** **PASS** (`exit 0` for both `ipv4_only` and `with_ipv6` variants).
- **Live PF anchor load / traffic block / tunnel-drop test / clean unload (`pfctl`):** **BLOCKED** — `sudo -n true` returned `SUDO_NOPASS:NO` (requires interactive Terminal password), **and** host `/etc/pf.conf` audit uncovered **VPN-SEC-06** (default `/etc/pf.conf` only evaluates `anchor "com.apple/*"`, so `com.lavray.vpn.killswitch` is currently detached unless explicitly hooked in). Rule-generation and syntax tests are **not** counted as proof of system-level enforcement.

---

## 6. Secret Handling & IPC Boundary Audit

- All VPN IPC handlers in `src/main/ipc/register-handlers.ts` (lines `1916–2082`) use `handleTrusted(...)` and Zod payload validation (`validateIpcPayload(...)`).
- `VPN_PICK_WIREGUARD_FILE` enforces `stat.isFile() && !stat.isSymbolicLink() && stat.size <= 16_384`.
- Private keys and preshared keys are stored exclusively in `SecretVault` (`safeStorage`), excluded from SQLite `vpn.servers` and renderer payloads, and scrubbed by `redactSecrets()` / `redactObjectSecrets()`.
- `PostUp`, `PreUp`, `PostDown`, `SaveConfig`, and `Table` directives are strictly blocked by `parseWireGuardConfig()`.
- `writeSecureFileNoFollow()` prevents symlink escapes and sets mode `0600`; `wipeAndRemoveFile()` zero-fills before unlink.
- Remote websites in `WebContentsView` have zero access to `window.lavray` or Electron APIs (`[SEC-1]` E2E **PASS**).

---

## 7. Residual Risks

1. **No live WireGuard tunnel tested locally:** Cannot claim zero DNS/IPv4/IPv6/WebRTC/PF leaks across an actual OS-level VPN tunnel until `wireguard-tools` + `wireguard-go` and a live peer `.conf` are provisioned and tested.
2. **Browser Kill Switch scope:** Default `browser_only` mode protects LAVRAY Chromium sessions, **not** arbitrary non-browser macOS applications.
3. **DNS via non-RFC1918 public resolvers under PF:** `block drop out all` covers non-RFC1918 outbound traffic outside the tunnel, while RFC1918 LAN access remains allowed (except ports `53`/`853`). Confirm live with `pfctl` + `tcpdump` once privileged testing is approved.
4. **WebRTC with external STUN servers:** Tested with `{ iceServers: [] }`; external STUN/TURN leak testing remains blocked without a live tunnel.
5. **Pre-existing external blockers (outside VPN):** PostgreSQL CI integration (`DOCKER_DOWN`), macOS code signing/notarization (no Developer ID identity), and 3 upstream high `npm audit` advisories (`linkedom`/`htmlparser2`/`domutils`).
