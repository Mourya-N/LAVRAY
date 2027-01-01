# LAVRAY VPN — Live WireGuard Tunnel Qualification Report

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Branch:** `main`  
**Baseline HEAD:** `467b20dad1abc8494d7a5352aafb78e59f40ce45` (working tree contains uncommitted VPN UX & leak-hardening changes)

---

## 1. Host Environment & Prerequisites

Inspected directly on the MacBook Air M4 host (sensitive addresses redacted):

- **OS:** macOS `27.4` (Build `26D5036l`)
- **Architecture:** `arm64` (Apple Silicon)
- **WireGuard binaries (installed via Homebrew `arm64_golden_gate` with user approval):**
  - `wg`: `/opt/homebrew/bin/wg` (`wireguard-tools v1.0.20260223`)
  - `wg-quick`: `/opt/homebrew/bin/wg-quick`
  - `wireguard-go`: `/opt/homebrew/bin/wireguard-go` (`wireguard-go v0.0.20250522`, `darwin-arm64`)
  - Crypto smoke test: `/opt/homebrew/bin/wg genkey | /opt/homebrew/bin/wg pubkey` → **PASS** (`44`-char base64 public key + newline = `45` bytes)
  - `/Applications/WireGuard.app`: **not installed**
- **macOS network utilities & PF status:**
  - `/sbin/pfctl` (present; `pfctl -n -f` syntax check **exit 0** for both IPv4-only and IPv6 variants; `sudo -n true` returned `SUDO_NOPASS:NO`, so live PF loading requires interactive Terminal elevation)
  - **Host `/etc/pf.conf` audit finding (`VPN-SEC-06`):** default `/etc/pf.conf` only evaluates `anchor "com.apple/*"`, NOT `anchor "com.lavray.vpn.killswitch"`, and documents reference-counted `pfctl -E` / `-X` instead of bare `pfctl -e`.
  - `/usr/sbin/scutil` (present; `scutil --nc list` returned **0** configured macOS System VPN services)
  - `/usr/sbin/networksetup` (present)
  - `/sbin/route` (present)
  - `/sbin/ifconfig` (present)
  - `/usr/sbin/netstat` (present)
- **Package manager:** Homebrew available at `/opt/homebrew/bin/brew`
  - Verified official Homebrew formulae (not installed — awaiting explicit user approval):
    - `wireguard-tools` `1.0.20260223` (`https://www.wireguard.com/`)
    - `wireguard-go` `0.0.20250522` (`https://www.wireguard.com/`)
- **Current host routing snapshot (redacted):**
  - Default IPv4 route via physical interface `en0` (`<redacted LAN IPv4 gateway>`).
  - Default IPv6 route via `en0` (`<redacted link-local gateway>`) plus 4 macOS-managed `utun0..utun3` system interfaces.
  - 2 global IPv6 addresses active on `en0` (redacted).
  - 2 OS DNS resolvers reported by `scutil --dns`: 1 IPv6 resolver and 1 **RFC1918 private IPv4 resolver** (`10.x.x.x`, exact address redacted).
- **Live WireGuard peer `.conf` provided:** **No** (`LAVRAY_LIVE_WG_CONF` unset; no user-supplied `.conf` path).
- **Can `MacOsSystemVpnAdapter` provide a tunnel without WireGuard CLI tools?**  
  Yes, architecturally it wraps `/usr/sbin/scutil --nc start|stop|status` for native macOS NetworkExtension / System Settings VPN services. However, `scutil --nc list` shows **0 configured services** on this host, so it cannot establish a tunnel until the user configures one in macOS System Settings.

### Prerequisite Matrix

| Requirement | Detected | Required | Status |
|---|---|---|---|
| WireGuard tools (`wg`, `wg-quick`, `wireguard-go`) | Installed (`/opt/homebrew/bin/`, `v1.0.20260223` / `v0.0.20250522`) | Yes (for WireGuard CLI path) | **PASS** |
| macOS System VPN service (`scutil --nc`) | 0 services configured | Alternative to WireGuard CLI | **BLOCKED** |
| Live peer configuration (`.conf`) | None provided | Yes | **BLOCKED** |
| Tunnel handshake (live peer) | Waiting for live `.conf` + interactive `sudo` | Yes | **BLOCKED** |
| IPv4 routing (live tunnel) | Default route currently on `en0` | Yes | **BLOCKED** |
| IPv6 protection (live tunnel) | 2 global IPv6 addresses on `en0` (no IPv6 tunnel) | Yes | **BLOCKED** |
| DNS leak test (packet/routing) | Resolver inspection only; no live tunnel | Yes | **BLOCKED** |
| PF syntax validation (`pfctl -n -f`) | Exit `0` for IPv4-only & IPv6 variants | Yes | **PASS** |
| PF enforcement (`pfctl` live load) | `SUDO_NOPASS:NO` + `VPN-SEC-06` unattached anchor finding in `/etc/pf.conf` | If system mode enabled | **BLOCKED** |

### Remaining Live Test Command (Once You Have a User-Controlled `.conf`)

```bash
# Run in an interactive Terminal so sudo can prompt for your macOS password:
LAVRAY_LIVE_WG_CONF=/path/to/your-test.conf node scripts/verify-vpn-live.mjs
```

---

## 2. Real Tunnel Qualification Findings

- **Handshake, transfer counters, route-table diff, and before/after public IPv4 egress:** **BLOCKED** (`wg`, `wg-quick`, and `wireguard-go` are installed at `/opt/homebrew/bin/`, but no live peer `.conf` has been provided). No mock or fabricated handshake results are reported as real tunnel evidence.
- **Full-tunnel vs. split-tunnel route check (code & unit test):**
  - `WireGuardCliAdapter.connect()` verifies `/sbin/route -n get <probeTarget>` equals the created `utun` interface for `0.0.0.0/0` full-tunnel profiles and disconnects + throws `ROUTE_UNVERIFIED` on mismatch.
  - **Defect fixed in this phase:** `MacOsSystemVpnAdapter.connect()` and `pollHealth()` previously hardcoded `routeVerified: true` without inspecting the OS routing table; both now call `verifyDefaultRouteInterface(parsed.interfaceName, '1.1.1.1')`.
  - **Defect fixed in this phase:** `VpnService.pollTunnelHealth()` previously ignored `snap.routeVerified === false` when `snap.alive === true` (silent route loss after Wi-Fi roam or DHCP change); full-tunnel profiles now engage the fail-closed Kill Switch immediately when `routeVerified === false`, while split-tunnel profiles (`AllowedIPs != 0.0.0.0/0`) remain unaffected.

---

## 3. Network Transition & Recovery Status

| Scenario | Evidence Type | Result |
|---|---|---|
| Full-tunnel default-route loss while interface stays up | Unit test (`vpn-leak-hardening.test.ts`) | **PASS** (Kill Switch engaged) |
| Split-tunnel profile with default route on physical NIC | Unit test (`vpn-leak-hardening.test.ts`) | **PASS** (no false Kill Switch) |
| App restart after crash with Kill Switch armed (`lastKillSwitchRecoveryPending: true`) | Unit test (`vpn-leak-hardening.test.ts`) | **PASS** (`CRASH_RECOVERY_LOCKED` fail-closed) |
| Unexpected tunnel drop + reconnect + session history | Unit test (`vpn-system.test.ts`) | **PASS** |
| Real Wi-Fi disconnect / reconnect over live tunnel | Real OS test | **BLOCKED** (no live tunnel) |
| Real macOS sleep / wake over live tunnel | Real OS test | **BLOCKED** (no live tunnel) |
| Real WireGuard process kill / stale `utun` cleanup | Real OS test | **BLOCKED** (no live tunnel) |

---

## 4. Real WireGuard Tunnel Verdict

- **Real WireGuard Tunnel Protection:** **BLOCKED** — awaiting WireGuard binaries (`wireguard-tools` + `wireguard-go` or a configured macOS System VPN profile) and a legitimate user-controlled WireGuard endpoint `.conf`.
