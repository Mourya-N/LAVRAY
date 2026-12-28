import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MACOS_PF_ANCHOR_PATH,
  MACOS_PF_PARENT_ANCHOR,
  VpnLeakShield,
  hasExpectedLavrayPfRules,
  isChildAnchorAttached,
  isParentAnchorEvaluated,
  isPfTokenListedInReferences,
  isValidPfToken,
  parsePfEnableToken,
  parsePfEnabled,
  type PfCommandRunner
} from '@main/vpn/leak-shield';

const SAMPLE_TOKEN = '1234567890123456789';
const SAMPLE_NORMALIZED_RULES = [
  'pass quick on lo0 all',
  'pass quick on utun5 all',
  'pass out quick proto udp from any to 198.51.100.25 port = 51820 keep state',
  'block drop out quick inet6 all',
  'block drop out quick proto tcp from any to 10.0.0.0/8 port = domain',
  'block drop out quick proto udp from any to 10.0.0.0/8 port = 53',
  'block drop out quick proto tcp from any to 10.0.0.0/8 port = 853',
  'block drop out quick proto tcp from any to 172.16.0.0/12 port = domain',
  'block drop out quick proto udp from any to 172.16.0.0/12 port = 53',
  'block drop out quick proto tcp from any to 172.16.0.0/12 port = domain-s',
  'block drop out quick proto tcp from any to 192.168.0.0/16 port = domain',
  'block drop out quick proto udp from any to 192.168.0.0/16 port = 53',
  'block drop out quick proto tcp from any to 192.168.0.0/16 port = 853',
  'block drop out all'
].join('\n');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lavray-pf-test-'));
}

describe('macOS PF Anchor Hierarchy & Reference-Counted Token Lifecycle (VPN-SEC-06)', () => {
  it('parses strictly numeric pfctl -E tokens and rejects malformed/injectable strings', () => {
    expect(isValidPfToken(SAMPLE_TOKEN)).toBe(true);
    expect(isValidPfToken('abc')).toBe(false);
    expect(isValidPfToken('123; rm -rf /')).toBe(false);
    expect(isValidPfToken('')).toBe(false);

    expect(parsePfEnableToken(`pf enabled\nToken : ${SAMPLE_TOKEN}\n`)).toBe(SAMPLE_TOKEN);
    expect(parsePfEnableToken(`token: 99887766\n`)).toBe('99887766');
    expect(parsePfEnableToken('No token here')).toBeNull();
    expect(parsePfEnableToken('Token : not-a-number')).toBeNull();
  });

  it('distinguishes active evaluated parent wildcard, comments, and attached child anchors', () => {
    expect(parsePfEnabled('Status: Enabled for 0 days 01:02:03\n')).toBe(true);
    expect(parsePfEnabled('Status: Disabled\n')).toBe(false);

    expect(isParentAnchorEvaluated('anchor "com.apple/*" all\n')).toBe(true);
    expect(isParentAnchorEvaluated('anchor "com.apple/*"\n')).toBe(true);
    expect(isParentAnchorEvaluated(`anchor "${MACOS_PF_ANCHOR_PATH}" all\n`)).toBe(true);
    // Conditional/scoped anchor rules MUST NOT pass (per man pf.conf!)
    expect(isParentAnchorEvaluated('anchor "com.apple/*" on lo0 all\n')).toBe(false);
    expect(isParentAnchorEvaluated('anchor "com.apple/*" proto tcp from any to any port 80\n')).toBe(false);
    expect(isParentAnchorEvaluated('# anchor "com.apple/*"\npass out all\n')).toBe(false);
    expect(isParentAnchorEvaluated('anchor "com.other/*"\n')).toBe(false);

    // Exact digit-boundary matching for persisted PF reference tokens
    expect(isPfTokenListedInReferences(`   0  pfctl   ${SAMPLE_TOKEN}  2026-12-27\n`, SAMPLE_TOKEN)).toBe(true);
    expect(isPfTokenListedInReferences(`   0  pfctl   9${SAMPLE_TOKEN}  2026-12-27\n`, SAMPLE_TOKEN)).toBe(false);
    expect(isPfTokenListedInReferences('', SAMPLE_TOKEN)).toBe(false);

    expect(isChildAnchorAttached('200.AirDrop\n250.ApplicationFirewall\ncom.lavray.vpn.killswitch\n')).toBe(true);
    expect(isChildAnchorAttached(`com.apple/250.ApplicationFirewall\n${MACOS_PF_ANCHOR_PATH}\n`)).toBe(true);
    expect(isChildAnchorAttached('200.AirDrop\n250.ApplicationFirewall\n')).toBe(false);

    expect(hasExpectedLavrayPfRules(SAMPLE_NORMALIZED_RULES, false)).toBe(true);
    expect(hasExpectedLavrayPfRules('pass quick on lo0 all\n', false)).toBe(false);
    // Partial RFC1918 coverage (missing 192.168.0.0/16 DNS block) MUST fail verification!
    const missing192 = SAMPLE_NORMALIZED_RULES.split('\n').filter((l) => !l.includes('192.168.0.0/16')).join('\n');
    expect(hasExpectedLavrayPfRules(missing192, false)).toBe(false);
    // Missing DoT (port 853/domain-s) MUST fail verification!
    const missingDot = SAMPLE_NORMALIZED_RULES.split('\n').filter((l) => !l.includes('853') && !l.includes('domain-s')).join('\n');
    expect(hasExpectedLavrayPfRules(missingDot, false)).toBe(false);
    // When IPv6 is NOT tunneled, missing inet6 block MUST fail verification
    expect(hasExpectedLavrayPfRules(SAMPLE_NORMALIZED_RULES.replace('block drop out quick inet6 all\n', ''), false)).toBe(false);
    // When IPv6 IS tunneled, omitting inet6 block is valid
    expect(hasExpectedLavrayPfRules(SAMPLE_NORMALIZED_RULES.replace('block drop out quick inet6 all\n', ''), true)).toBe(true);
  });

  it('arms cleanly using pfctl -E token, isolated child anchor, full hierarchy verification, and releases ONLY its own token with -F rules', async () => {
    const dir = makeTempDir();
    const calls: string[][] = [];
    let rulesLoaded = false;
    let pfEnabled = false;

    const runner: PfCommandRunner = async (args) => {
      calls.push(args);
      if (args[0] === '-E') {
        pfEnabled = true;
        return { stdout: '', stderr: `pf enabled\nToken : ${SAMPLE_TOKEN}\n`, exitCode: 0 };
      }
      if (args[0] === '-a' && args[1] === MACOS_PF_ANCHOR_PATH && args[2] === '-f') {
        rulesLoaded = true;
        return { stdout: '', stderr: '', exitCode: 0 };
      }
      if (args[0] === '-s' && args[1] === 'info') {
        return { stdout: pfEnabled ? 'Status: Enabled for 0 days\n' : 'Status: Disabled\n', stderr: '', exitCode: 0 };
      }
      if (args[0] === '-sr') {
        return { stdout: 'anchor "com.apple/*" all\n', stderr: '', exitCode: 0 };
      }
      if (args[0] === '-a' && args[1] === MACOS_PF_PARENT_ANCHOR && args[2] === '-s' && args[3] === 'Anchors') {
        return { stdout: rulesLoaded ? `200.AirDrop\n250.ApplicationFirewall\ncom.lavray.vpn.killswitch\n` : '200.AirDrop\n', stderr: '', exitCode: 0 };
      }
      if (args[0] === '-a' && args[1] === MACOS_PF_ANCHOR_PATH && args[2] === '-sr') {
        return { stdout: rulesLoaded ? SAMPLE_NORMALIZED_RULES : '', stderr: '', exitCode: 0 };
      }
      if (args[0] === '-a' && args[1] === MACOS_PF_ANCHOR_PATH && args[2] === '-F' && args[3] === 'rules') {
        rulesLoaded = false;
        return { stdout: 'rules cleared\n', stderr: '', exitCode: 0 };
      }
      if (args[0] === '-s' && args[1] === 'References') {
        return { stdout: `   0  pfctl   ${SAMPLE_TOKEN}  2026-12-27\n`, stderr: '', exitCode: 0 };
      }
      if (args[0] === '-X' && args[1] === SAMPLE_TOKEN) {
        return { stdout: '', stderr: 'Token deleted\n', exitCode: 0 };
      }
      return { stdout: '', stderr: `unexpected args: ${args.join(' ')}`, exitCode: 1 };
    };

    try {
      const persisted: Array<{ token: string | null; recoveryRequired: boolean }> = [];
      const shield = new VpnLeakShield({ pfCommandRunner: runner });
      shield.setPfLifecyclePersistence((rec) => persisted.push({ token: rec.token, recoveryRequired: rec.recoveryRequired }));

      const armed = await shield.armMacOsPfAnchor({
        runtimeDir: dir,
        endpointHost: '198.51.100.25',
        endpointPort: 51820,
        ifaceName: 'utun5',
        tunnelHasIpv6: false
      });
      expect(armed.armed).toBe(true);
      expect(armed.pfState.status).toBe('active_verified');
      expect(armed.pfState.pfEnabled).toBe(true);
      expect(armed.pfState.parentAnchorEvaluated).toBe(true);
      expect(armed.pfState.childAnchorAttached).toBe(true);
      expect(armed.pfState.rulesPresent).toBe(true);
      expect(armed.pfState.tokenRetained).toBe(true);
      expect(armed.pfState.trafficEnforcementTested).toBe(false); // Never conflate rule verification with live packet test!
      expect(shield.getPfEnableToken()).toBe(SAMPLE_TOKEN);

      // Re-arming MUST be idempotent and MUST NOT acquire a second token
      const rearmed = await shield.armMacOsPfAnchor({
        runtimeDir: dir,
        endpointHost: '198.51.100.25',
        endpointPort: 51820,
        ifaceName: 'utun5',
        tunnelHasIpv6: false
      });
      expect(rearmed.armed).toBe(true);
      expect(calls.filter((c) => c[0] === '-E')).toHaveLength(1);

      // Never uses bare `-e` or destructive `-F all`!
      expect(calls.some((c) => c[0] === '-e')).toBe(false);
      expect(calls.some((c) => c.includes('all') && c.includes('-F'))).toBe(false);

      const disarmed = await shield.disarmMacOsPfAnchor();
      expect(disarmed.disarmed).toBe(true);
      expect(disarmed.pfState.status).toBe('inactive');
      expect(shield.getPfEnableToken()).toBeNull();
      expect(calls.some((c) => c[0] === '-X' && c[1] === SAMPLE_TOKEN)).toBe(true);
      expect(calls.some((c) => c[0] === '-a' && c[1] === MACOS_PF_ANCHOR_PATH && c[2] === '-F' && c[3] === 'rules')).toBe(true);
      expect(persisted.some((p) => p.token === SAMPLE_TOKEN)).toBe(true);
      expect(persisted[persisted.length - 1].token).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects detached anchor (parent wildcard absent), rolls back LAVRAY anchor & token, and NEVER reports armed', async () => {
    const dir = makeTempDir();
    const calls: string[][] = [];
    const runner: PfCommandRunner = async (args) => {
      calls.push(args);
      if (args[0] === '-E') return { stdout: `Token : ${SAMPLE_TOKEN}\n`, stderr: '', exitCode: 0 };
      if (args[0] === '-a' && args[2] === '-f') return { stdout: '', stderr: '', exitCode: 0 };
      if (args[0] === '-s' && args[1] === 'info') return { stdout: 'Status: Enabled\n', stderr: '', exitCode: 0 };
      if (args[0] === '-sr') return { stdout: 'pass out all\n', stderr: '', exitCode: 0 }; // NO com.apple/* anchor!
      if (args[0] === '-a' && args[1] === MACOS_PF_PARENT_ANCHOR && args[3] === 'Anchors') {
        return { stdout: 'com.lavray.vpn.killswitch\n', stderr: '', exitCode: 0 };
      }
      if (args[0] === '-a' && args[1] === MACOS_PF_ANCHOR_PATH && args[2] === '-sr') {
        return { stdout: SAMPLE_NORMALIZED_RULES, stderr: '', exitCode: 0 };
      }
      if (args[0] === '-s' && args[1] === 'References') {
        return { stdout: `   0  pfctl   ${SAMPLE_TOKEN}  2026-12-27\n`, stderr: '', exitCode: 0 };
      }
      if (args[0] === '-a' && args[2] === '-F' && args[3] === 'rules') return { stdout: '', stderr: '', exitCode: 0 };
      if (args[0] === '-X' && args[1] === SAMPLE_TOKEN) return { stdout: '', stderr: '', exitCode: 0 };
      return { stdout: '', stderr: '', exitCode: 1 };
    };

    try {
      const shield = new VpnLeakShield({ pfCommandRunner: runner });
      const res = await shield.armMacOsPfAnchor({
        runtimeDir: dir,
        endpointHost: '198.51.100.25',
        endpointPort: 51820,
        ifaceName: 'utun5',
        tunnelHasIpv6: false
      });
      expect(res.armed).toBe(false);
      expect(res.pfState.status).toBe('detached');
      expect(res.pfState.parentAnchorEvaluated).toBe(false);
      expect(shield.isSystemPfArmed()).toBe(false);
      expect(shield.getPfEnableToken()).toBeNull();
      expect(calls.some((c) => c[0] === '-a' && c[2] === '-F' && c[3] === 'rules')).toBe(true);
      expect(calls.some((c) => c[0] === '-X' && c[1] === SAMPLE_TOKEN)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('handles partial failures cleanly: anchor load failure releases token; unparseable token flags recovery_required; failed cleanup retains token', async () => {
    const dir = makeTempDir();
    try {
      // 1. Anchor load fails -> releases token immediately
      const released: string[] = [];
      const shield1 = new VpnLeakShield({
        pfCommandRunner: async (args) => {
          if (args[0] === '-E') return { stdout: `Token : ${SAMPLE_TOKEN}\n`, stderr: '', exitCode: 0 };
          if (args[0] === '-a' && args[2] === '-f') return { stdout: '', stderr: 'syntax error', exitCode: 1 };
          if (args[0] === '-X') {
            released.push(args[1]);
            return { stdout: '', stderr: '', exitCode: 0 };
          }
          return { stdout: '', stderr: '', exitCode: 1 };
        }
      });
      const r1 = await shield1.armMacOsPfAnchor({ runtimeDir: dir, endpointHost: '198.51.100.25', endpointPort: 51820 });
      expect(r1.armed).toBe(false);
      expect(r1.pfState.status).toBe('error');
      expect(released).toEqual([SAMPLE_TOKEN]);

      // 2. Unparseable token -> recovery_required, never guesses token
      const shield2 = new VpnLeakShield({
        pfCommandRunner: async (args) => {
          if (args[0] === '-E') return { stdout: 'pf enabled (no token)\n', stderr: '', exitCode: 0 };
          return { stdout: '', stderr: '', exitCode: 1 };
        }
      });
      const r2 = await shield2.armMacOsPfAnchor({ runtimeDir: dir, endpointHost: '198.51.100.25', endpointPort: 51820 });
      expect(r2.armed).toBe(false);
      expect(r2.pfState.status).toBe('recovery_required');
      expect(r2.pfState.recoveryRequired).toBe(true);

      // 3. Disarm failure retains token & recoveryRequired=true (never falsely clears state)
      const shield3 = new VpnLeakShield({
        pfCommandRunner: async (args) => {
          if (args[0] === '-a' && args[2] === '-F') return { stdout: '', stderr: 'Permission denied', exitCode: 1 };
          if (args[0] === '-X') return { stdout: '', stderr: 'Permission denied', exitCode: 1 };
          return { stdout: '', stderr: 'Permission denied', exitCode: 1 };
        }
      });
      shield3.restorePersistedPfLifecycle({
        anchorPath: MACOS_PF_ANCHOR_PATH,
        token: SAMPLE_TOKEN,
        recoveryRequired: true,
        lastError: 'Simulated crash while armed',
        updatedAt: Date.now()
      });
      const d3 = await shield3.disarmMacOsPfAnchor();
      expect(d3.disarmed).toBe(false);
      expect(d3.pfState.status).toBe('recovery_required');
      expect(d3.pfState.recoveryRequired).toBe(true);
      expect(d3.pfState.tokenRetained).toBe(true);
      expect(shield3.getPfEnableToken()).toBe(SAMPLE_TOKEN);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serializes concurrent arm/disarm calls without token races', async () => {
    const dir = makeTempDir();
    let maxConcurrent = 0;
    let active = 0;
    const runner: PfCommandRunner = async (args) => {
      active += 1;
      maxConcurrent = Math.max(maxConcurrent, active);
      await new Promise((r) => setTimeout(r, 10));
      active -= 1;
      if (args[0] === '-E') return { stdout: `Token : ${SAMPLE_TOKEN}\n`, stderr: '', exitCode: 0 };
      if (args[0] === '-a' && args[2] === '-f') return { stdout: '', stderr: '', exitCode: 0 };
      if (args[0] === '-s' && args[1] === 'info') return { stdout: 'Status: Enabled\n', stderr: '', exitCode: 0 };
      if (args[0] === '-sr') return { stdout: 'anchor "com.apple/*" all\n', stderr: '', exitCode: 0 };
      if (args[0] === '-a' && args[1] === MACOS_PF_PARENT_ANCHOR && args[3] === 'Anchors') {
        return { stdout: 'com.lavray.vpn.killswitch\n', stderr: '', exitCode: 0 };
      }
      if (args[0] === '-a' && args[1] === MACOS_PF_ANCHOR_PATH && args[2] === '-sr') {
        return { stdout: SAMPLE_NORMALIZED_RULES, stderr: '', exitCode: 0 };
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    };

    try {
      const shield = new VpnLeakShield({ pfCommandRunner: runner });
      await Promise.all([
        shield.armMacOsPfAnchor({ runtimeDir: dir, endpointHost: '198.51.100.25', endpointPort: 51820 }),
        shield.armMacOsPfAnchor({ runtimeDir: dir, endpointHost: '198.51.100.25', endpointPort: 51820 }),
        shield.disarmMacOsPfAnchor()
      ]);
      expect(shield.getPfEnableToken()).toBeNull();
      expect(shield.getPfState().status).toBe('inactive');
      expect(maxConcurrent).toBeLessThanOrEqual(5); // Promise.all inside verifyPfHierarchy runs 5 read-only checks concurrently (-s info, -sr, -s Anchors, anchor -sr, -s References)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reconciles persisted PF token against pfctl -s References without clearing uncertain kernel state', async () => {
    // Case A: Permission denied -> MUST retain token & recovery_required
    const s1 = new VpnLeakShield({
      pfCommandRunner: async () => ({ stdout: '', stderr: 'Permission denied', exitCode: 1 })
    });
    s1.restorePersistedPfLifecycle({
      anchorPath: MACOS_PF_ANCHOR_PATH,
      token: SAMPLE_TOKEN,
      recoveryRequired: true,
      lastError: 'Simulated crash',
      updatedAt: Date.now()
    });
    expect(await s1.probeMacOsPfAnchor()).toBe(false);
    expect(s1.getPfEnableToken()).toBe(SAMPLE_TOKEN);
    expect(s1.getPfState().status).toBe('recovery_required');

    // Case B: References readable, token absent, anchor STILL loaded -> MUST retain recovery_required
    const s2 = new VpnLeakShield({
      pfCommandRunner: async (args) => {
        if (args[0] === '-s' && args[1] === 'info') return { stdout: 'Status: Enabled\n', stderr: '', exitCode: 0 };
        if (args[0] === '-sr') return { stdout: 'anchor "com.apple/*" all\n', stderr: '', exitCode: 0 };
        if (args[0] === '-a' && args[1] === MACOS_PF_PARENT_ANCHOR && args[3] === 'Anchors') {
          return { stdout: 'com.lavray.vpn.killswitch\n', stderr: '', exitCode: 0 };
        }
        if (args[0] === '-a' && args[1] === MACOS_PF_ANCHOR_PATH && args[2] === '-sr') {
          return { stdout: SAMPLE_NORMALIZED_RULES, stderr: '', exitCode: 0 };
        }
        if (args[0] === '-s' && args[1] === 'References') {
          return { stdout: '   0  pfctl   999999  2026-12-27\n', stderr: '', exitCode: 0 };
        }
        return { stdout: '', stderr: '', exitCode: 1 };
      }
    });
    s2.restorePersistedPfLifecycle({
      anchorPath: MACOS_PF_ANCHOR_PATH,
      token: SAMPLE_TOKEN,
      recoveryRequired: true,
      lastError: 'Simulated crash',
      updatedAt: Date.now()
    });
    expect(await s2.probeMacOsPfAnchor()).toBe(true);
    expect(s2.getPfEnableToken()).toBe(SAMPLE_TOKEN);

    // Case C: References readable, token absent, anchor empty -> safe to clear stale token
    const s3 = new VpnLeakShield({
      pfCommandRunner: async (args) => {
        if (args[0] === '-s' && args[1] === 'info') return { stdout: 'Status: Disabled\n', stderr: '', exitCode: 0 };
        if (args[0] === '-sr') return { stdout: 'anchor "com.apple/*" all\n', stderr: '', exitCode: 0 };
        if (args[0] === '-a' && args[1] === MACOS_PF_PARENT_ANCHOR && args[3] === 'Anchors') {
          return { stdout: '', stderr: '', exitCode: 0 };
        }
        if (args[0] === '-a' && args[1] === MACOS_PF_ANCHOR_PATH && args[2] === '-sr') {
          return { stdout: '', stderr: '', exitCode: 0 };
        }
        if (args[0] === '-s' && args[1] === 'References') {
          return { stdout: '', stderr: '', exitCode: 0 };
        }
        return { stdout: '', stderr: '', exitCode: 1 };
      }
    });
    s3.restorePersistedPfLifecycle({
      anchorPath: MACOS_PF_ANCHOR_PATH,
      token: SAMPLE_TOKEN,
      recoveryRequired: true,
      lastError: 'Simulated crash before reboot',
      updatedAt: Date.now()
    });
    await s3.probeMacOsPfAnchor();
    expect(s3.getPfEnableToken()).toBeNull();
  });

  it.skipIf(process.platform !== 'darwin' || !fs.existsSync('/sbin/pfctl'))(
    'passes real Apple /sbin/pfctl -n syntax validation for IPv4-only and IPv6 anchor rules',
    () => {
      const dir = makeTempDir();
      const shield = new VpnLeakShield();
      try {
        for (const hasIpv6 of [false, true]) {
          const rules = shield.generateMacOsPfAnchorRules('198.51.100.25', 51820, 'utun5', hasIpv6);
          const conf = path.join(dir, `lavray-pf-${hasIpv6 ? 'v6' : 'v4'}.conf`);
          fs.writeFileSync(conf, rules, { mode: 0o600 });
          // Real Apple pfctl syntax check (non-privileged, zero kernel state change)
          execFileSync('/sbin/pfctl', ['-n', '-f', conf], { stdio: 'pipe' });
        }
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  );

  it('keeps real PF unavailable on non-darwin hosts while allowing injected mock runners for cross-platform CI tests', async () => {
    const dir = makeTempDir();
    const origDesc = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
    try {
      const prodShield = new VpnLeakShield();
      const prodRes = await prodShield.armMacOsPfAnchor({ runtimeDir: dir, endpointHost: '198.51.100.25', endpointPort: 51820 });
      expect(prodRes.armed).toBe(false);
      expect(prodRes.pfState.status).toBe('unavailable');

      const mockShield = new VpnLeakShield({
        pfCommandRunner: async (args) => {
          if (args[0] === '-E') return { stdout: `Token : ${SAMPLE_TOKEN}\n`, stderr: '', exitCode: 0 };
          if (args[0] === '-a' && args[2] === '-f') return { stdout: '', stderr: '', exitCode: 0 };
          if (args[0] === '-s' && args[1] === 'info') return { stdout: 'Status: Enabled\n', stderr: '', exitCode: 0 };
          if (args[0] === '-sr') return { stdout: 'pass out all\n', stderr: '', exitCode: 0 };
          if (args[0] === '-a' && args[1] === MACOS_PF_PARENT_ANCHOR && args[3] === 'Anchors') {
            return { stdout: 'com.lavray.vpn.killswitch\n', stderr: '', exitCode: 0 };
          }
          if (args[0] === '-a' && args[1] === MACOS_PF_ANCHOR_PATH && args[2] === '-sr') {
            return { stdout: SAMPLE_NORMALIZED_RULES, stderr: '', exitCode: 0 };
          }
          if (args[0] === '-s' && args[1] === 'References') {
            return { stdout: `   0  pfctl   ${SAMPLE_TOKEN}  2026-12-27\n`, stderr: '', exitCode: 0 };
          }
          return { stdout: '', stderr: '', exitCode: 0 };
        }
      });
      const mockRes = await mockShield.armMacOsPfAnchor({ runtimeDir: dir, endpointHost: '198.51.100.25', endpointPort: 51820 });
      expect(mockRes.armed).toBe(false);
      expect(mockRes.pfState.status).toBe('detached');
    } finally {
      Object.defineProperty(process, 'platform', origDesc);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
