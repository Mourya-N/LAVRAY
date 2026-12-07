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
    "maxPeers": 250,
    "multiHopRole": "standard",
    "multiHopPairedExitId": null
  }
]
```

## 3. Multi-Hop (Double VPN Entry → Exit) Topology

LAVRAY supports cascaded Multi-Hop only when paired Entry and Exit WireGuard servers exist and the Entry node routes its downstream `AllowedIPs = 0.0.0.0/0` to the Exit peer via a server-side WireGuard hop. Configure pairs in `LAVRAY_VPN_SERVERS_JSON`:

```json
[
  {
    "id": "ch-zrh-entry",
    "name": "Zurich Entry Hop",
    "country": "Switzerland",
    "countryCode": "CH",
    "city": "Zurich",
    "endpointHost": "entry-ch.yourdomain.com",
    "endpointPort": 51820,
    "publicKey": "<ENTRY_PUBLIC_KEY>",
    "tunnelCidrV4": "10.67.0.0/24",
    "dnsServers": ["9.9.9.9"],
    "allowedIps": ["0.0.0.0/0"],
    "mtu": 1380,
    "multiHopRole": "entry",
    "multiHopPairedExitId": "se-sto-exit"
  },
  {
    "id": "se-sto-exit",
    "name": "Stockholm Exit Hop",
    "country": "Sweden",
    "countryCode": "SE",
    "city": "Stockholm",
    "endpointHost": "exit-se.yourdomain.com",
    "endpointPort": 51820,
    "publicKey": "<EXIT_PUBLIC_KEY>",
    "tunnelCidrV4": "10.68.0.0/24",
    "dnsServers": ["9.9.9.9"],
    "allowedIps": ["0.0.0.0/0"],
    "mtu": 1380,
    "multiHopRole": "exit"
  }
]
```

On the **Entry** host, add a dedicated `wg1` interface peering to the **Exit** host (`PersistentKeepalive = 25`) and policy-route ingress packets from `wg0` (`10.67.0.0/24`) out through `wg1`. Client packets then traverse `LAVRAY → Entry (CH) → Exit (SE) → Internet` cleanly.

## 4. Dedicated IP Inventory

To offer claimable static exit IPs reserved per user/device, set `LAVRAY_VPN_DEDICATED_IPS_JSON`:

```json
[
  {
    "id": "dip-fra-01",
    "serverId": "eu-fra-01",
    "country": "Germany",
    "city": "Frankfurt",
    "ipAddress": "10.66.0.240"
  }
]
```

Signed-in clients can claim/release available Dedicated IPs via `/api/v1/vpn/dedicated-ips`.

## 5. Connect from LAVRAY Browser

- **macOS Client Requirements**: Install `wireguard-tools` (`brew install wireguard-tools` — pulls `wg`, `wg-quick`, and `wireguard-go`), OR configure a WireGuard profile in macOS System Settings (`scutil --nc`). Note that macOS PF system-level Kill Switch rules (`anchor "com.lavray.vpn.killswitch"`) require root authorization (`/sbin/pfctl`).
- Open **VPN** in LAVRAY's toolbar -> **Settings → VPN & Tunnel** -> sign in to LAVRAY Cloud -> **Sync Cloud Nodes** -> **Register Key**, or import any WireGuard `.conf` directly.

## 6. Privacy Boundaries

- Your client WireGuard Private Key stays strictly inside LAVRAY's OS keychain-encrypted `SecretVault` (`safeStorage`).
- LAVRAY Cloud Backend stores only your registered client Public Key and allocated tunnel IP (`10.66.0.x/32`)—never browsing URLs or DNS logs.
- Any WireGuard server operator you choose sees encrypted tunnel packets exiting that server node; choose or self-host a server whose logging policy you trust.
