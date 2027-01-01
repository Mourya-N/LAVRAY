# LAVRAY VPN — macOS PF Kill Switch Architecture Report

**Date:** 2026-12-27  
**Repository:** `/Users/mouuuryan/LAVRAY`  
**Branch:** `main`  
**Current HEAD:** `55e1f1466278c4cb3ed56cfbf3eb173615197f0e` (pre-push baseline: `467b20dad1abc8494d7a5352aafb78e59f40ce45`; safety-review edits uncommitted)

---

## 1. Host PF Configuration & Semantics (`man pf.conf` / `man pfctl`)

Inspected directly on macOS `27.4` (`Build 26D5036l`, `arm64`):

- **`/etc/pf.conf`:** Evaluates `anchor "com.apple/*"` and loads `load anchor "com.apple" from "/etc/pf.anchors/com.apple"`.
- **`/etc/pf.anchors/com.apple`:** Evaluates `anchor "200.AirDrop/*"` and `anchor "250.ApplicationFirewall/*"`.
- **`man pf.conf` semantics (verified on host):**
  - *Quick termination:* "Matching filter and translation rules marked with the quick option are final and abort the evaluation of the rules in other anchors and the main ruleset." Because `200.AirDrop` and `250.ApplicationFirewall` sort before `com.lavray.vpn.killswitch` under `com.apple/*`, any `pass quick` rule inside those preceding Apple anchors **would abort evaluation before LAVRAY's Kill Switch rules run**. Checking them live requires an elevated Terminal (`Part A/B` in `LAVRAY_VPN_PF_LIVE_ENFORCEMENT_QUALIFICATION.md`).
  - *Conditional anchor rules:* "Optionally, anchor rules can specify packet filtering parameters... When parameters are used, the anchor rule is only evaluated for matching packets." Accordingly, `isParentAnchorEvaluated()` now **rejects** scoped anchor rules such as `anchor "com.apple/*" on lo0` or `anchor "com.apple/*" proto tcp`.
- **`man pfctl` semantics (verified on host):**
  - `-E` enables PF, increments the enable reference count, and prints `Token : <numeric_token>`.
  - `-X <token>` releases only the reference represented by that token.
  - `-s References` lists active PF-enable tokens (pid/name, token, timestamp).
  - `-s info` reports global `Status: Enabled` / `Disabled`.
  - `-a com.apple -s Anchors` lists child anchors directly under `com.apple`.
  - `-a <anchor> -F rules` flushes only filter rules inside the named anchor (never `-F all`).

---

## 2. Evaluated Child-Anchor Architecture

- **Parent anchor:** `MACOS_PF_PARENT_ANCHOR = 'com.apple'`
- **Dedicated production child anchor:** `MACOS_PF_ANCHOR_PATH = 'com.apple/com.lavray.vpn.killswitch'`
- Never modifies `/etc/pf.conf`, never uses bare `pfctl -e`, never uses `pfctl -F all`, and never touches unrelated anchors or tokens.
- **Privilege model:** Runs `/sbin/pfctl` directly if `uid === 0`, otherwise via non-interactive `/usr/bin/sudo -n /sbin/pfctl`. When elevation is unavailable, it fails closed (`unverified` / `recovery_required`) without claiming system-wide protection.

---

## 3. Eight Distinct PF Status & Verification Fields

Corrected from earlier "six-state" wording: `VpnMacOsPfState` in [vpn-types.ts](file:///Users/mouuuryan/LAVRAY/src/shared/vpn-types.ts) exposes **8 distinct verification/state booleans** (plus metadata `status`, `anchorPath`, `parentAnchor`, `lastError`, `checkedAt`):

| # | Field | Meaning |
|---|---|---|
| 1 | `pfEnabled` | `pfctl -s info` reports `Status: Enabled` |
| 2 | `parentAnchorEvaluated` | Active main ruleset (`pfctl -sr`) has an **unscoped** `anchor "com.apple/*"` (or exact anchor) rule |
| 3 | `childAnchorAttached` | `pfctl -a com.apple -s Anchors` lists `com.lavray.vpn.killswitch` |
| 4 | `anchorLoaded` | `pfctl -a com.apple/com.lavray.vpn.killswitch -sr` returned non-empty output |
| 5 | `rulesPresent` | Normalized rules contain `block drop out all`, **all three** RFC1918 CIDRs blocking DNS (`53`/`domain`) **and** DoT (`853`/`domain-s`), and (when `!tunnelHasIpv6`) `block drop out quick inet6 all` |
| 6 | `tokenRetained` | Numeric `pfctl -E` reference token (`/^\d{1,32}$/`) retained by LAVRAY |
| 7 | `trafficEnforcementTested` | Explicitly `false` unless live packet-level blocking verification ran |
| 8 | `recoveryRequired` | `true` whenever partial arm/disarm, unparseable token, or crash leaves uncertain kernel state |

`systemPfArmed` is strictly `true` **only** when `pfEnabled && parentAnchorEvaluated && childAnchorAttached && rulesPresent && status === 'active_verified'`.

### Token Reconciliation & Crash Recovery
- Non-secret PF lifecycle metadata (`anchorPath`, `token`, `recoveryRequired`, `lastError`, `updatedAt`) persists under SQLite key `vpn.pf_lifecycle` (never exposed through mutable renderer settings).
- On restart, `verifyPfHierarchy()` checks `pfctl -s References` using exact digit-boundary matching (`isPfTokenListedInReferences()`). A stale token is cleared **only** when `pfctl -s References` succeeds (`exitCode === 0`), the token is absent, **and** the freshly queried anchor is empty (`!anchorLoaded`). If permission is denied or rules remain loaded, `token` and `recoveryRequired: true` are preserved.

---

## 4. Files Hardened in This Safety Review

- [leak-shield.ts](file:///Users/mouuuryan/LAVRAY/src/main/vpn/leak-shield.ts): Tightened `isParentAnchorEvaluated()` to reject conditional/scoped anchors; tightened `hasExpectedLavrayPfRules()` to require all 3 RFC1918 CIDRs for both DNS (`53`/`domain`) and DoT (`853`/`domain-s`); added `isPfTokenListedInReferences()` and safe kernel reconciliation against `pfctl -s References`.
- [vpn-pf-lifecycle.test.ts](file:///Users/mouuuryan/LAVRAY/tests/unit/vpn-pf-lifecycle.test.ts): Added negative tests for scoped anchor rules, missing `192.168.0.0/16` DNS block, missing DoT block, exact token boundary matching, and crash-restart reconciliation (`8/8` passing, including real `/sbin/pfctl -n` syntax validation).
