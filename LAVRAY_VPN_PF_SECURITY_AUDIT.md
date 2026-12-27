# LAVRAY VPN — macOS PF Security Audit

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Branch:** `main`  
**Current HEAD:** `55e1f1466278c4cb3ed56cfbf3eb173615197f0e` (pre-push baseline: `467b20dad1abc8494d7a5352aafb78e59f40ce45`; safety-review edits uncommitted)

---

## 1. Status of VPN-SEC-01 Through VPN-SEC-06

| Finding | Description | Source / Unit / Syntax | Live Kernel OS |
|---|---|---|---|
| **VPN-SEC-01** | PF rule ordering (`lo0`, tunnel iface, endpoint UDP first) + all 3 RFC1918 CIDRs blocking TCP/UDP `53`/`853` before LAN pass | **PASS** (unit + real `/sbin/pfctl -n`) | **BLOCKED** (interactive `sudo` required) |
| **VPN-SEC-02** | Removed `allowedEndpointHost` exemption from browser HTTP/HTTPS/WS Kill Switch | **PASS** (unit + real Electron Chromium probe) | **PASS** (browser scope) |
| **VPN-SEC-03** | `MacOsSystemVpnAdapter` calls `verifyDefaultRouteInterface()` instead of hardcoding `routeVerified: true` | **PASS** (source/typecheck/build) | **BLOCKED** (0 macOS VPN services configured) |
| **VPN-SEC-04** | `VpnService.pollTunnelHealth()` engages Kill Switch on full-tunnel default-route loss while interface stays up | **PASS** (unit — full-tunnel & split-tunnel cases) | **BLOCKED** (no live `.conf` endpoint) |
| **VPN-SEC-05** | Cleanup failure retains `recoveryRequired` / `tokenRetained` instead of falsely clearing PF state | **PASS** (unit) | **BLOCKED** (interactive `sudo` required) |
| **VPN-SEC-06** | Evaluated child anchor (`com.apple/com.lavray.vpn.killswitch`), 8-field PF verification model, unscoped parent check, all-3-RFC1918 DNS/DoT check, reference-counted `pfctl -E` / `-X <token>`, `pfctl -s References` reconciliation, zero `-F all` / zero bare `-e` | **PASS** (source + `8/8` tests incl. real `/sbin/pfctl -n`) | **BLOCKED** (live hierarchy & packet tests unexecuted — `SUDO_NOPASS:NO`) |

---

## 2. Independent Safety Findings Addressed in This Review

1. **Conditional/scoped parent anchor false positive (`isParentAnchorEvaluated`):** Per `man pf.conf`, anchor rules may carry filtering parameters (`on lo0`, `proto tcp`). Tightened regex to match only unscoped `anchor "com.apple/*"` (optionally followed by `all`).
2. **Partial RFC1918 DNS/DoT check (`hasExpectedLavrayPfRules`):** Previously used `||` across the 3 RFC1918 CIDRs and did not check DoT (`853`/`domain-s`). Now requires **all three** (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) for both DNS (`53`/`domain`) and DoT (`853`/`domain-s`).
3. **Token reconciliation gap (`pfctl -s References`):** Added exact digit-boundary `isPfTokenListedInReferences()` so persisted tokens are reconciled against kernel state without falsely clearing uncertain state when `Permission denied` or when rules remain loaded.
4. **Unsafe manual qualification procedure fixed:** Replaced the old manual script that loaded/flushed production anchor `com.apple/com.lavray.vpn.killswitch` with a strictly isolated temporary child anchor (`com.apple/com.lavray.vpn.selftest.<timestamp>.<pid>`) and automatic `trap` rollback in [LAVRAY_VPN_PF_LIVE_ENFORCEMENT_QUALIFICATION.md](file:///Users/mouuuryan/LAVRAY/LAVRAY_VPN_PF_LIVE_ENFORCEMENT_QUALIFICATION.md).
5. **Documentation reconciliation:** Fixed inconsistent "six-field" wording and updated older reports so installed WireGuard CLI tools (`/opt/homebrew/bin/wg` `v1.0.20260223`, `wg-quick`, `wireguard-go` `v0.0.20250522`) are never incorrectly described as missing.

---

## 3. Known Architectural Limitations & Residual Risks

1. **Preceding Apple anchor `pass quick` risk:** Per `man pf.conf`, any matching `pass quick` rule inside `com.apple/200.AirDrop/*` or `com.apple/250.ApplicationFirewall/*` terminates PF evaluation before `com.apple/com.lavray.vpn.killswitch` runs. This **must** be inspected live during the interactive Terminal check (`Part A`/`Part B`) before claiming zero-bypass OS-wide enforcement.
2. **Live kernel verification remains `BLOCKED`:** `sudo -n true` returned `SUDO_NOPASS:NO`. No privileged command was run automatically.
3. **WireGuard endpoint:** `wireguard-tools` and `wireguard-go` are installed at `/opt/homebrew/bin/`, but no user-controlled live `.conf` endpoint has been supplied.
4. **Interactive privilege helper:** Without a signed privileged helper / `SMAppService` daemon, non-root desktop launches require `sudo -n` or root to arm `browser_and_system_pf`; otherwise LAVRAY honestly falls back to `browser_only` protection and marks PF `unverified`.
