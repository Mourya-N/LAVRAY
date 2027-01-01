# 10 — VPN and PF Security Qualification

- **Status:** **BLOCKED** (no live WireGuard endpoint `.conf`; `SUDO_NOPASS:NO`)
- **Architecture:** WireGuard **BYO-configuration / self-hosted** model (`src/main/vpn/leak-shield.ts`, evaluated child-anchor `com.apple/com.lavray.vpn.killswitch`, reference-counted `pfctl -E`/`-X`).
- **Verified Automated Tests:** `vpn-leak-hardening.test.ts`, `vpn-system.test.ts`, `vpn-pf-lifecycle.test.ts`, `vpn-control-plane.integration.test.ts`, and GUI E2E `[VPN]` all passed in this candidate run.
- **Advertising Boundary:** Do **not** claim verified system-wide packet-level VPN enforcement or hosted VPN servers until a live WireGuard peer and authorized isolated PF anchor test complete. Describe browser-level controls honestly as BYO WireGuard + browser leak shield.
