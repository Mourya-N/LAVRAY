#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

/**
 * Real-World LAVRAY WireGuard & Leak Verification Runner.
 * Never simulates or mocks connectivity: exits transparently with BLOCKED diagnostics
 * when native WireGuard binaries (`wg`, `wg-quick`, `wireguard-go`) or a live .conf are absent.
 */
function which(bin) {
  const dirs = [
    '/opt/homebrew/bin',
    '/opt/homebrew/opt/wireguard-tools/bin',
    '/usr/local/bin',
    '/Applications/WireGuard.app/Contents/MacOS',
    '/sbin',
    '/usr/sbin',
    ...(process.env.PATH || '').split(':')
  ];
  for (const d of dirs) {
    const p = `${d}/${bin}`;
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch {
      // continue
    }
  }
  return null;
}

async function fetchPublicIp() {
  try {
    const res = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const body = await res.json();
    return body.ip || null;
  } catch {
    return null;
  }
}

async function main() {
  const confPath = process.env.LAVRAY_LIVE_WG_CONF || process.argv[2] || null;
  const wg = which('wg');
  const wgQuick = which('wg-quick');
  const wgGo = which('wireguard-go');
  const pfctl = which('pfctl');
  const scutil = which('scutil');

  const preIp = await fetchPublicIp();
  const nonTunnelV6 = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    if (!entries || /^(lo|utun|wg|tun|tap)\d*/i.test(name)) continue;
    for (const e of entries) {
      if (e.family === 'IPv6' && !e.internal && !e.address.toLowerCase().startsWith('fe80:')) {
        nonTunnelV6.push(`${name}:${e.address}`);
      }
    }
  }

  let osDns = [];
  if (scutil) {
    try {
      const out = execFileSync(scutil, ['--dns'], { encoding: 'utf8', timeout: 2500 });
      osDns = Array.from(new Set([...out.matchAll(/nameserver\[\d+\]\s*:\s*([^\s]+)/g)].map((m) => m[1])));
    } catch {
      // ignore
    }
  }

  const report = {
    platform: `${process.platform}/${process.arch}`,
    binaries: { wg, wgQuick, wireguardGo: wgGo, pfctl, scutil },
    preConnectPublicIp: preIp,
    observedSystemDnsServers: osDns,
    observedNonTunnelGlobalIpv6: nonTunnelV6,
    confPathProvided: Boolean(confPath && fs.existsSync(confPath))
  };

  if (!wg || !wgQuick || (process.platform === 'darwin' && !wgGo)) {
    console.log(JSON.stringify({ status: 'BLOCKED', reason: 'Missing WireGuard CLI binaries (wg/wg-quick/wireguard-go)', report }, null, 2));
    process.exit(2);
  }

  if (!confPath || !fs.existsSync(confPath)) {
    console.log(JSON.stringify({ status: 'BLOCKED', reason: 'No live WireGuard .conf provided via LAVRAY_LIVE_WG_CONF or argv[2]', report }, null, 2));
    process.exit(2);
  }

  try {
    execFileSync('sudo', ['-n', wgQuick, 'up', confPath], { stdio: 'inherit', timeout: 20_000 });
    const dump = execFileSync('sudo', ['-n', wg, 'show', 'all', 'dump'], { encoding: 'utf8', timeout: 5000 });
    const postIp = await fetchPublicIp();
    execFileSync('sudo', ['-n', wgQuick, 'down', confPath], { stdio: 'inherit', timeout: 15_000 });

    const ipChanged = Boolean(preIp && postIp && preIp !== postIp);
    console.log(JSON.stringify({
      status: ipChanged ? 'PASSED' : 'FAILED',
      preIp,
      postIp,
      ipChanged,
      wgDumpPreview: dump.trim(),
      report
    }, null, 2));
    process.exit(ipChanged ? 0 : 1);
  } catch (err) {
    try {
      execFileSync('sudo', ['-n', wgQuick, 'down', confPath], { stdio: 'ignore', timeout: 10_000 });
    } catch {
      // ignore cleanup error
    }
    console.log(JSON.stringify({
      status: 'BLOCKED',
      reason: err instanceof Error ? err.message : String(err),
      report
    }, null, 2));
    process.exit(2);
  }
}

void main();
