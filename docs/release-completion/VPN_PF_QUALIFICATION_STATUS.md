# VPN and macOS PF Qualification Status

- **Status:** **BLOCKED** (external live endpoint + privileged root requirement)

## Verified Architecture Posture

- LAVRAY operates a **WireGuard BYO-configuration / self-hosted** VPN model (no hosted LAVRAY VPN fleet is claimed or fabricated).
- `src/main/vpn/leak-shield.ts` implements the evaluated child-anchor architecture (`com.apple/com.lavray.vpn.killswitch`) and reference-counted `pfctl -E` / `pfctl -X` lifecycle.
- Automated unit & control-plane integration tests pass inside the current suite (`vpn-leak-hardening.test.ts`, `vpn-system.test.ts`, `vpn-pf-lifecycle.test.ts`, `vpn-control-plane.integration.test.ts`).

## Why Live Kernel Verification Is Blocked

1. No live WireGuard `.conf` endpoint is provisioned on this host.
2. Automated non-interactive privileged execution (`sudo pfctl`) is unavailable (`SUDO_NOPASS:NO`).
3. No privileged PF or networking changes were executed during this qualification run.
