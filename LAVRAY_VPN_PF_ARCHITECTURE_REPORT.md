# LAVRAY VPN — macOS PF Kill Switch Architecture Report

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Branch:** `main`  
**Baseline HEAD:** `467b20dad1abc8494d7a5352aafb78e59f40ce45` (uncommitted VPN UX, leak-hardening, and PF lifecycle changes)

---

## 1. Host PF Configuration Findings

Inspected directly on macOS `27.4` (`Build 26D5036l`, `arm64`):

- **`/etc/pf.conf`:** Evaluates `anchor "com.apple/*"` and loads `load anchor "com.apple" from "/etc/pf.anchors/com.apple"`.
- **`/etc/pf.anchors/com.apple`:** Evaluates `anchor "200.AirDrop/*"` and `anchor "250.ApplicationFirewall/*"`.
- **`man pfctl` (macOS 27.4):**
  - `-E` enables PF, increments the enable reference count, and outputs `Token : <numeric_token>`.
  - `-X <token>` releases only the reference represented by that token.
  - `-s info` reports global `Status: Enabled` / `Disabled`.
  - `-s Anchors` (`-a com.apple -s Anchors`) lists child anchors attached under a parent anchor.
  - `-a <anchor> -F rules` flushes only filter rules in the specified anchor (without flushing unrelated rulesets or PF state).

### Why the Old Design Failed (`VPN-SEC-06`)
Previously, `VpnLeakShield` loaded rules into top-level `com.lavray.vpn.killswitch`, enabled PF with bare `pfctl -e`, flushed with `-F all`, and treated `stdout.includes('block drop out all')` from `-a com.lavray.vpn.killswitch -sr` as `systemPfArmed = true`. On default macOS `/etc/pf.conf`, `com.lavray.vpn.killswitch` is **never evaluated**.

---

## 2. Redesigned Evaluated Anchor Architecture

- **Parent anchor constant:** `MACOS_PF_PARENT_ANCHOR = 'com.apple'`
- **Dedicated isolated child anchor:** `MACOS_PF_ANCHOR_PATH = 'com.apple/com.lavray.vpn.killswitch'`
- **Never modifies `/etc/pf.conf`.**
- **Never flushes unrelated anchors or uses `pfctl -F all`.**
- **Never uses bare `pfctl -e`.**
- **Lexicographical evaluation order note:** Under `com.apple/*`, Apple's `200.AirDrop` and `250.ApplicationFirewall` remain untouched and precede `com.lavray.vpn.killswitch`.
- **Privilege model:** `defaultRunPfctl` executes `/sbin/pfctl` directly if `uid === 0`, otherwise via `/usr/bin/sudo -n /sbin/pfctl`. It never prompts inside automated probes/disarm calls and fails closed (`unverified` / `recovery_required`) when elevation is unavailable. *(A signed privileged helper / `SMAppService` daemon is recommended for interactive one-click desktop PF activation without `sudo -n`.)*

---

## 3. Six-State Reference-Counted Lifecycle

Added `VpnPfStatus` and `VpnMacOsPfState` in [vpn-types.ts](file:///Users/mouuuryan/LAVRAY/src/shared/vpn-types.ts), exposed via `VpnStatus.leakShield.pfState`:

| Independent Field | Meaning |
|---|---|
| `pfEnabled` | `pfctl -s info` reports `Status: Enabled` |
| `anchorLoaded` | `pfctl -a com.apple/com.lavray.vpn.killswitch -sr` is non-empty |
| `parentAnchorEvaluated` | Active main ruleset (`pfctl -sr`) evaluates `anchor "com.apple/*"` (ignoring comments) |
| `childAnchorAttached` | `pfctl -a com.apple -s Anchors` lists LAVRAY's child anchor |
| `rulesPresent` | Normalized anchor rules contain `block drop out all`, RFC1918 DNS/DoT block (`53`/`domain`), and (when `!tunnelHasIpv6`) `block drop out quick inet6 all` |
| `tokenRetained` | Numeric `pfctl -E` reference token (`/^\d{1,32}$/`) retained by LAVRAY |
| `trafficEnforcementTested` | Explicitly `false` unless live packet-level blocking verification ran |
| `recoveryRequired` | `true` whenever partial arm/disarm or crash leaves uncertain kernel state |

`systemPfArmed` is strictly `true` **only** when `pfEnabled && parentAnchorEvaluated && childAnchorAttached && rulesPresent && status === 'active_verified'`.

### Persistence & Race Safety
- Non-secret PF lifecycle metadata (`anchorPath`, `token`, `recoveryRequired`, `lastError`, `updatedAt`) is stored in SQLite under dedicated key `vpn.pf_lifecycle` (never exposed through mutable `VpnSettings` / `VpnSettingsPatchSchema`).
- All `armMacOsPfAnchor`, `disarmMacOsPfAnchor`, and `probeMacOsPfAnchor` operations are serialized through a private `pfOperationQueue` promise chain.

---

## 4. Files Modified / Added

- [vpn-types.ts](file:///Users/mouuuryan/LAVRAY/src/shared/vpn-types.ts): Added `VpnPfStatus`, `VpnMacOsPfState`, and optional `pfState` on `VpnStatus.leakShield`.
- [leak-shield.ts](file:///Users/mouuuryan/LAVRAY/src/main/vpn/leak-shield.ts): Implemented evaluated child anchor path, pure parsers (`isValidPfToken`, `parsePfEnableToken`, `parsePfEnabled`, `isParentAnchorEvaluated`, `isChildAnchorAttached`, `hasExpectedLavrayPfRules`), serialized `pfOperationQueue`, reference-counted `pfctl -E` / `-X <token>`, `-F rules` cleanup, rollback on detached/partial arm, and injectable `PfCommandRunner`.
- [vpn-service.ts](file:///Users/mouuuryan/LAVRAY/src/main/vpn/vpn-service.ts): Added `SETTING_VPN_PF_LIFECYCLE` persistence/restore on `init()`, audit event `vpn_pf_arm_failed` when PF arm/verification fails, and honest `kill_switch` audit status reporting in `runLeakAudit()`.
- [vpn-pf-lifecycle.test.ts](file:///Users/mouuuryan/LAVRAY/tests/unit/vpn-pf-lifecycle.test.ts): Added 7 tests (6 unit lifecycle/failure/concurrency tests + 1 real Apple `/sbin/pfctl -n` syntax validation test).
