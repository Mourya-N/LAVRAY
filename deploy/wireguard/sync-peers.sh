#!/usr/bin/env bash
set -euo pipefail

# Sync active WireGuard peer public keys and allocated /32 tunnel IPs
# from LAVRAY Cloud Backend PostgreSQL onto a running WireGuard interface (`wg0`).
# Usage on VPN exit server (as root):
#   DATABASE_URL=postgres://... SERVER_ID=eu-fra-01 WG_IFACE=wg0 ./sync-peers.sh

DATABASE_URL="${DATABASE_URL:?DATABASE_URL is required}"
SERVER_ID="${SERVER_ID:?SERVER_ID is required}"
WG_IFACE="${WG_IFACE:-wg0}"

if ! command -v wg >/dev/null 2>&1 || ! command -v psql >/dev/null 2>&1; then
  echo "ERROR: 'wg' and 'psql' are required on the WireGuard exit host." >&2
  exit 1
fi

echo "[sync-peers] Synchronizing peers for server=${SERVER_ID} onto ${WG_IFACE}..."

# Read active (non-revoked) client public keys & allocated IPs from Postgres
ACTIVE_ROWS="$(psql "${DATABASE_URL}" -At -F $'\t' -c \
  "SELECT public_key, assigned_ipv4 FROM vpn_device_registrations WHERE server_id = '${SERVER_ID}' AND revoked_at IS NULL;")"

# Compare against currently loaded WireGuard peers and remove revoked peers
CURRENT_PEERS="$(wg show "${WG_IFACE}" peers || true)"
for p in ${CURRENT_PEERS}; do
  if ! printf '%s\n' "${ACTIVE_ROWS}" | awk -F '\t' '{print $1}' | grep -Fxq "${p}"; then
    wg set "${WG_IFACE}" peer "${p}" remove || true
    echo "[sync-peers] Removed revoked peer ${p:0:12}..."
  fi
done

# Ensure all active registered peers exist with their exact allocated /32 tunnel IP
printf '%s\n' "${ACTIVE_ROWS}" | while IFS=$'\t' read -r PUBKEY ASSIGNED_IP; do
  [ -z "${PUBKEY}" ] && continue
  wg set "${WG_IFACE}" peer "${PUBKEY}" allowed-ips "${ASSIGNED_IP}" persistent-keepalive 25
done

echo "[sync-peers] Sync complete."
