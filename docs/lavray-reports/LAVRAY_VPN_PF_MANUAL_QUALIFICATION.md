# LAVRAY Browser — VPN & macOS PF Manual Qualification Procedure

- **Timestamp (UTC):** `2026-12-27T17:36:43Z`
- **Repository:** `/Users/mouuuryan/LAVRAY`
- **Branch:** `main`
- **Baseline HEAD:** `08228044cc77c24a06b9a725c0998a13effa5820`
- **Host Status:**
  - `wg`: `/opt/homebrew/bin/wg` *(installed)*
  - `wg-quick`: `/opt/homebrew/bin/wg-quick` *(installed)*
  - `wireguard-go`: `/opt/homebrew/bin/wireguard-go` *(installed)*
  - Non-interactive `sudo`: **`SUDO_NOPASS:NO`** (no privileged commands executed in this session)
  - Live WireGuard `.conf` endpoint: **None provided**
- **Status:** Automated VPN/PF unit & E2E checks **`PASS`** (`[VPN]` in `37/37` E2E). Live kernel PF enforcement and live WireGuard tunnel tests **`BLOCKED`**.

---

## 1. Architecture Reference Verified in Source

From `src/main/vpn/leak-shield.ts`:

- `MACOS_PF_PARENT_ANCHOR = 'com.apple'`
- `MACOS_PF_CHILD_LEAF = 'com.lavray.vpn.killswitch'`
- `MACOS_PF_ANCHOR_PATH = 'com.apple/com.lavray.vpn.killswitch'`
- `isParentAnchorEvaluated()` strictly requires an unscoped `anchor "com.apple/*"` (or explicit `com.apple/com.lavray.vpn.killswitch` / `com.apple`) rule, ignoring comments and rejecting interface- or protocol-scoped anchors.
- `isPfTokenListedInReferences()` matches numeric tokens emitted by `pfctl -E` against `pfctl -s References` using digit-boundary matching before releasing via `pfctl -X <token>`.

---

## 2. Safe Isolated macOS PF Kernel Self-Test (Never Touches Production Anchor)

**Safety rule:** Do **not** load test rules into `com.apple/com.lavray.vpn.killswitch` and do **not** flush it. Always use a unique temporary child anchor (`com.apple/com.lavray.vpn.selftest.<timestamp>.<pid>`), never modify `/etc/pf.conf`, and always release the exact reference token emitted by `pfctl -E`.

Run manually in an interactive macOS terminal with administrator privileges:

```bash
set -euo pipefail

SELFTEST_LEAF="com.lavray.vpn.selftest.$(date +%s).$$"
SELFTEST_ANCHOR="com.apple/${SELFTEST_LEAF}"
RULES_FILE="$(mktemp /tmp/lavray-pf-selftest.XXXXXX)"
TOKEN=""

cleanup() {
  echo "[cleanup] flushing temporary anchor ${SELFTEST_ANCHOR}"
  sudo pfctl -a "${SELFTEST_ANCHOR}" -F all >/dev/null 2>&1 || true
  if [[ -n "${TOKEN}" ]]; then
    echo "[cleanup] releasing PF reference token ${TOKEN}"
    sudo pfctl -X "${TOKEN}" >/dev/null 2>&1 || true
  fi
  rm -f "${RULES_FILE}"
}
trap cleanup EXIT

echo "1) Verify root ruleset evaluates com.apple/* without interface/proto restrictions:"
sudo pfctl -sr | grep -E 'anchor\s+"com\.apple(/\*)?"'

echo "2) Check baseline PF status and references:"
sudo pfctl -s info | head -n 10
sudo pfctl -s References

echo "3) Enable PF with reference counting and capture token:"
PF_OUT="$(sudo pfctl -E 2>&1)"
echo "${PF_OUT}"
TOKEN="$(printf '%s\n' "${PF_OUT}" | awk -F: '/Token/ {gsub(/[[:space:]]/, "", $2); print $2}')"
test -n "${TOKEN}"

echo "4) Validate and load isolated test rule (loopback-only TCP test port 18080):"
cat > "${RULES_FILE}" <<'EOF'
block return out quick on lo0 proto tcp to 127.0.0.1 port 18080
EOF
sudo pfctl -n -f "${RULES_FILE}"
sudo pfctl -a "${SELFTEST_ANCHOR}" -f "${RULES_FILE}"

echo "5) Confirm isolated anchor is attached and loaded:"
sudo pfctl -a com.apple -s Anchors | grep -F "${SELFTEST_LEAF}"
sudo pfctl -a "${SELFTEST_ANCHOR}" -sr

echo "6) Verify preceding com.apple anchors do not short-circuit evaluation (record output):"
sudo pfctl -a com.apple -s Anchors

echo "7) Test actual packet enforcement (expected: connection refused/blocked on 127.0.0.1:18080):"
# Start a throwaway listener in another tab (e.g., python3 -m http.server 18080 --bind 127.0.0.1), then run:
curl --max-time 3 http://127.0.0.1:18080/ && echo "UNEXPECTED: ALLOWED" || echo "EXPECTED: BLOCKED"
```

After the script exits, verify the `trap` removed the temporary anchor and released the reference token:

```bash
sudo pfctl -a com.apple -s Anchors | grep -F "${SELFTEST_LEAF}" || echo "OK: self-test anchor removed"
sudo pfctl -s References
```

---

## 3. Live WireGuard Tunnel Qualification (Requires Real `.conf`)

Once you have a valid non-production WireGuard configuration file stored securely outside the repository (do **not** commit or share private keys or public IP addresses):

```bash
npm run verify:vpn-live -- --config /secure/path/to/test-wg.conf
```

Verify and record (with all public IPv4/IPv6 addresses, LAN gateways, DNS servers, and keys redacted):

1. Tunnel handshake succeeds and interface comes up cleanly.
2. External IP changes to tunnel egress while connected.
3. DNS queries route strictly through tunnel DNS (no leak to host ISP resolver).
4. IPv6 and WebRTC leak checks show zero leaks.
5. Disconnecting restores normal routing and removes PF anchor cleanly with reference token released.
6. Forced disconnect / endpoint drop fails closed (Kill Switch blocks egress) until explicitly disabled.
