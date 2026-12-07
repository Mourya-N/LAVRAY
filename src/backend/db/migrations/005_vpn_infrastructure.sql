-- LAVRAY Cloud Backend VPN Control Plane Migration 005
-- Stores server public metadata and WireGuard device public-key allocations only.
-- Never stores server private keys, DNS logs, or user browsing traffic.

CREATE TABLE IF NOT EXISTS vpn_servers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  country_code TEXT NOT NULL,
  city TEXT NOT NULL,
  endpoint_host TEXT NOT NULL,
  endpoint_port INTEGER NOT NULL,
  public_key TEXT NOT NULL,
  tunnel_cidr_v4 TEXT NOT NULL,
  tunnel_cidr_v6 TEXT,
  dns_servers_json JSONB NOT NULL DEFAULT '["10.66.0.1"]'::jsonb,
  allowed_ips_json JSONB NOT NULL DEFAULT '["0.0.0.0/0", "::/0"]'::jsonb,
  mtu INTEGER NOT NULL DEFAULT 1420,
  max_peers INTEGER NOT NULL DEFAULT 250,
  active_peers INTEGER NOT NULL DEFAULT 0,
  healthy BOOLEAN NOT NULL DEFAULT TRUE,
  last_health_check_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS vpn_device_registrations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  server_id TEXT NOT NULL REFERENCES vpn_servers(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  assigned_ip_v4 TEXT NOT NULL,
  assigned_ip_v6 TEXT,
  revoked_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  UNIQUE(user_id, device_id, server_id)
);

CREATE INDEX IF NOT EXISTS idx_vpn_reg_user ON vpn_device_registrations(user_id);
CREATE INDEX IF NOT EXISTS idx_vpn_reg_server_ip ON vpn_device_registrations(server_id, assigned_ip_v4);
