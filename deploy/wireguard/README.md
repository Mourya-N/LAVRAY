# Self-Hosted LAVRAY WireGuard VPN Node Deployment

LAVRAY Browser does **not** ship shared third-party VPN server keys or invent fake VPN endpoints.
To run your own encrypted WireGuard VPN infrastructure backed by LAVRAY Cloud Backend:

## 1. Deploy the WireGuard Data-Plane Node

On your Linux VPS / cloud VM (with UDP `51820` open):

```bash
export WG_SERVER_PUBLIC_HOST=vpn.yourdomain.com
export WG_SERVER_PORT=51820
docker compose -f deploy/wireguard/docker-compose.vpn.yml up -d
```

Extract the server's **public** key from `/config/server/publickey-server` inside the container (never export the server private key).

## 2. Register the Node in LAVRAY Cloud Backend

Set `LAVRAY_VPN_SERVERS_JSON` in `docker-compose.yml` or backend environment:

```json
[
  {
    "id": "eu-fra-01",
    "name": "Frankfurt WireGuard #1",
    "country": "Germany",
    "countryCode": "DE",
    "city": "Frankfurt",
    "endpointHost": "vpn.yourdomain.com",
    "endpointPort": 51820,
    "publicKey": "<SERVER_PUBLIC_KEY_BASE64>",
    "tunnelCidrV4": "10.66.0.0/24",
    "dnsServers": ["1.1.1.1"],
    "allowedIps": ["0.0.0.0/0"],
    "mtu": 1420,
    "maxPeers": 250
  }
]
```

## 3. Connect from LAVRAY Browser

- **macOS Client Requirements**: Install `wireguard-tools` (`brew install wireguard-tools` — pulls `wg`, `wg-quick`, and `wireguard-go`), OR configure a WireGuard profile in macOS System Settings (`scutil --nc`).
- Open **VPN** in LAVRAY's toolbar -> **Settings → VPN & Tunnel** -> sign in to LAVRAY Cloud -> **Refresh Cloud Servers** -> **Register Device Key**, or import any WireGuard `.conf` directly.

## 4. Privacy Boundaries

- Your client WireGuard Private Key stays strictly inside LAVRAY's OS keychain-encrypted `SecretVault` (`safeStorage`).
- LAVRAY Cloud Backend stores only your registered client Public Key and allocated tunnel IP (`10.66.0.x/32`)—never browsing URLs or DNS logs.
- Any WireGuard server operator you choose sees encrypted tunnel packets exiting that server node; choose or self-host a server whose logging policy you trust.
