import { beforeEach, describe, expect, it } from 'vitest';
import { LavrayDatabase } from '../../src/main/db/database';
import { PlatformRepository } from '../../src/main/db/repositories/platform-repo';
import { AdBlocker } from '../../src/main/browser/ad-blocker';
import { detectStreamingPlatform, getScriptletsForUrl } from '../../src/main/browser/scriptlet-injector';

describe('Streaming Ad Blocker (YouTube, Prime Video, Netflix, Hotstar)', () => {
  let adBlocker: AdBlocker;

  beforeEach(() => {
    const db = new LavrayDatabase(':memory:');
    const repo = new PlatformRepository(db.db);
    adBlocker = new AdBlocker(repo);
  });

  it('blocks ad endpoints on YouTube, Prime Video, Netflix, and Hotstar without blocking normal video playback', () => {
    // YouTube ads vs normal video
    expect(adBlocker.classifyRequest('https://www.youtube.com/youtubei/v1/player/ad_break', 'https://www.youtube.com/watch?v=abc', 'xhr').block).toBe(true);
    expect(adBlocker.classifyRequest('https://www.youtube.com/api/stats/ads?v=abc', 'https://www.youtube.com/watch?v=abc', 'xhr').block).toBe(true);
    expect(adBlocker.classifyRequest('https://rr1---sn-abc.googlevideo.com/videoplayback?expire=1&adformat=15_2_1', 'https://www.youtube.com/', 'media').block).toBe(true);
    expect(adBlocker.classifyRequest('https://rr1---sn-abc.googlevideo.com/videoplayback?expire=1&itag=248', 'https://www.youtube.com/', 'media').block).toBe(false);

    // Prime Video ads vs normal playback
    expect(adBlocker.classifyRequest('https://aax-us-east.amazon-adsystem.com/e/dtb/bid', 'https://www.primevideo.com/', 'xhr').block).toBe(true);
    expect(adBlocker.classifyRequest('https://mads.amazon.com/ad/123', 'https://www.primevideo.com/', 'xhr').block).toBe(true);
    expect(adBlocker.classifyRequest('https://www.primevideo.com/detail/0ABC', 'https://www.primevideo.com/', 'mainFrame').block).toBe(false);

    // Netflix ads vs normal playback
    expect(adBlocker.classifyRequest('https://ads.netflix.com/v1/pod', 'https://www.netflix.com/', 'xhr').block).toBe(true);
    expect(adBlocker.classifyRequest('https://www.netflix.com/nq/msl_v1/cadmium/pbo_ad', 'https://www.netflix.com/', 'xhr').block).toBe(true);
    expect(adBlocker.classifyRequest('https://www.netflix.com/watch/80057281', 'https://www.netflix.com/', 'mainFrame').block).toBe(false);

    // Hotstar / JioHotstar ads vs normal playback
    expect(adBlocker.classifyRequest('https://hesads.akamaized.net/ad/seg1.ts', 'https://www.hotstar.com/', 'media').block).toBe(true);
    expect(adBlocker.classifyRequest('https://imasdk.googleapis.com/js/sdkloader/ima3.js', 'https://www.hotstar.com/', 'script').block).toBe(true);
    expect(adBlocker.classifyRequest('https://pubads.g.doubleclick.net/gampad/ads', 'https://www.jiohotstar.com/', 'xhr').block).toBe(true);
    expect(adBlocker.classifyRequest('https://www.hotstar.com/in/movies/sample', 'https://www.hotstar.com/', 'mainFrame').block).toBe(false);
  });

  it('generates cosmetic CSS hiding rules for all four streaming platforms', () => {
    expect(adBlocker.getCosmeticCssForUrl('https://www.youtube.com/watch?v=1')).toContain('ytd-ad-slot-renderer');
    expect(adBlocker.getCosmeticCssForUrl('https://www.primevideo.com/detail/1')).toContain('.atvwebplayersdk-ad-timer');
    expect(adBlocker.getCosmeticCssForUrl('https://www.netflix.com/watch/1')).toContain('[data-uia="ads-info"]');
    expect(adBlocker.getCosmeticCssForUrl('https://www.hotstar.com/in/watch')).toContain('[data-testid="ad-badge"]');
  });

  it('provides document_start scriptlets for YouTube, Prime, Netflix, and Hotstar and respects allowlist', () => {
    expect(detectStreamingPlatform('www.youtube.com')).toBe('youtube');
    expect(detectStreamingPlatform('www.primevideo.com')).toBe('prime');
    expect(detectStreamingPlatform('www.netflix.com')).toBe('netflix');
    expect(detectStreamingPlatform('www.hotstar.com')).toBe('hotstar');
    expect(detectStreamingPlatform('www.jiohotstar.com')).toBe('hotstar');
    expect(detectStreamingPlatform('example.com')).toBeNull();

    expect(getScriptletsForUrl('https://www.youtube.com/watch?v=1')).toContain('ytInitialPlayerResponse');
    expect(getScriptletsForUrl('https://www.primevideo.com/')).toContain('cuepointPlaylist');
    expect(getScriptletsForUrl('https://www.netflix.com/')).toContain('adBreakLocations');
    expect(getScriptletsForUrl('https://www.hotstar.com/')).toContain('google.ima');

    expect(adBlocker.getScriptletsForUrl('https://www.youtube.com/watch?v=1')).toBeTruthy();
    adBlocker.toggleDomainAllowlist('youtube.com', true);
    expect(adBlocker.getScriptletsForUrl('https://www.youtube.com/watch?v=1')).toBeNull();

    adBlocker.toggleDomainAllowlist('youtube.com', false);
    adBlocker.setGlobalEnabled(false);
    expect(adBlocker.getScriptletsForUrl('https://www.youtube.com/watch?v=1')).toBeNull();
  });

  it('prunes YouTube ad keys in JSON.parse, returns synthetic empty JSON for ad_break, and preserves normal adaptive streams', () => {
    // Must not block legitimate ctier=L adaptive streams while still blocking oad= and adformat=
    expect(
      adBlocker.classifyRequest(
        'https://rr2---sn-abc.googlevideo.com/videoplayback?expire=1&itag=248&ctier=L',
        'https://www.youtube.com/watch?v=1',
        'media'
      ).block
    ).toBe(false);
    expect(
      adBlocker.classifyRequest(
        'https://rr2---sn-abc.googlevideo.com/videoplayback?expire=1&adformat=15_2_1',
        'https://www.youtube.com/watch?v=1',
        'media'
      ).block
    ).toBe(true);

    const ytScript = getScriptletsForUrl('https://www.youtube.com/watch?v=1')!;
    expect(ytScript).toContain('JSON.parse');
    expect(ytScript).toContain('adBreakHeartbeatParams');
    expect(ytScript).toContain('new Response(\'{}\', { status: 200');
    expect(adBlocker.getCosmeticCssForUrl('https://www.youtube.com/watch?v=1')).toContain(
      '.ytp-ad-persistent-progress-bar-container'
    );
  });
});
