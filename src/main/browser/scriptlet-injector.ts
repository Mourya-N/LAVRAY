import { hostMatchesDomain } from './filter-parser';

export type StreamingPlatform = 'youtube' | 'prime' | 'netflix' | 'hotstar';

const PLATFORM_DOMAINS: Array<{ platform: StreamingPlatform; domains: string[] }> = [
  { platform: 'youtube', domains: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'] },
  {
    platform: 'prime',
    domains: ['primevideo.com', 'amazon.com', 'amazon.in', 'amazon.co.uk', 'amazon.de', 'amazon.co.jp']
  },
  { platform: 'netflix', domains: ['netflix.com'] },
  { platform: 'hotstar', domains: ['hotstar.com', 'jiohotstar.com'] }
];

export function detectStreamingPlatform(hostname: string): StreamingPlatform | null {
  const clean = hostname.toLowerCase().trim();
  if (!clean) return null;
  for (const entry of PLATFORM_DOMAINS) {
    if (entry.domains.some((d) => hostMatchesDomain(clean, d))) {
      return entry.platform;
    }
  }
  return null;
}

const YOUTUBE_SCRIPTLET = `(() => {
  if (window.__lavrayYtShieldV3) return;
  window.__lavrayYtShieldV3 = true;

  // Immediate CSS hide so ad progress bars/overlays never flash while player initializes
  try {
    const style = document.createElement('style');
    style.id = 'lavray-yt-instant-css';
    style.textContent = [
      '.ytp-ad-module, .ytp-ad-player-overlay, .ytp-ad-player-overlay-layout,',
      '.ytp-ad-preview-container, .ytp-ad-timed-pie-countdown-container,',
      '.ytp-ad-overlay-container, .ytp-ad-text-overlay, .ytp-ad-image-overlay,',
      '.ytp-ad-persistent-progress-bar-container, #player-ads, #masthead-ad,',
      'ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-banner-promo-renderer,',
      'ytd-action-companion-ad-renderer, ytd-companion-slot-renderer,',
      'ytd-promoted-sparkles-web-renderer, ytd-display-ad-renderer,',
      'ytd-enforcement-message-view-model { display: none !important; opacity: 0 !important; pointer-events: none !important; }'
    ].join(' ');
    (document.head || document.documentElement).appendChild(style);
  } catch {}

  const PRUNE_KEYS = new Set([
    'adPlacements',
    'playerAds',
    'adSlots',
    'adBreakHeartbeatParams',
    'adBreakParams',
    'adInfoRenderer',
    'enforcementMessageViewModel',
    'adPlacementRenderer',
    'promotedSparklesWebRenderer',
    'inFeedAdLayoutRenderer',
    'ssapConfig',
    'adSafetyReason'
  ]);

  const AD_ENDPOINT_RX = /\\/(?:youtubei\\/v1\\/player\\/ad_break|get_midroll_info|api\\/stats\\/ads|ptracking|pagead\\/|doubleclick\\.net)/i;
  const PLAYER_API_RX = /\\/youtubei\\/v1\\/(?:player|next|reel|browse|search)/i;
  const AD_HINT_STR_RX = /"(?:adPlacements|playerAds|adSlots|adBreakHeartbeatParams|adBreakParams|adPlacementRenderer|adSlotRenderer|promotedSparklesWebRenderer|inFeedAdLayoutRenderer)"/;

  function pruneYouTubeObject(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 14) return obj;
    if (Array.isArray(obj)) {
      for (let i = obj.length - 1; i >= 0; i--) {
        const item = obj[i];
        if (item && typeof item === 'object') {
          if (item.adSlotRenderer || item.adPlacementRenderer || item.promotedSparklesWebRenderer || item.inFeedAdLayoutRenderer) {
            obj.splice(i, 1);
            continue;
          }
          pruneYouTubeObject(item, depth + 1);
        }
      }
      return obj;
    }
    for (const key of Object.keys(obj)) {
      if (PRUNE_KEYS.has(key)) {
        if (Array.isArray(obj[key])) obj[key] = [];
        else delete obj[key];
      } else if (obj[key] && typeof obj[key] === 'object') {
        pruneYouTubeObject(obj[key], depth + 1);
      }
    }
    return obj;
  }

  // Hook JSON.parse early so inline player config & Response.text().then(JSON.parse) never expose ad placements
  const origJsonParse = JSON.parse;
  JSON.parse = function(text, reviver) {
    const parsed = origJsonParse.apply(this, arguments);
    if (typeof text === 'string' && text.length > 64 && AD_HINT_STR_RX.test(text) && parsed && typeof parsed === 'object') {
      try { pruneYouTubeObject(parsed); } catch {}
    }
    return parsed;
  };

  for (const propName of ['ytInitialPlayerResponse', 'ytInitialData']) {
    let current = window[propName];
    if (current && typeof current === 'object') {
      pruneYouTubeObject(current);
    }
    try {
      Object.defineProperty(window, propName, {
        configurable: true,
        enumerable: true,
        get() { return current; },
        set(val) {
          current = val && typeof val === 'object' ? pruneYouTubeObject(val) : val;
        }
      });
    } catch {}
  }

  // Prune ytplayer.config.args.raw_player_response if assigned dynamically
  try {
    let ytplayerVal = window.ytplayer;
    if (ytplayerVal && typeof ytplayerVal === 'object') pruneYouTubeObject(ytplayerVal);
    Object.defineProperty(window, 'ytplayer', {
      configurable: true,
      enumerable: true,
      get() { return ytplayerVal; },
      set(val) {
        ytplayerVal = val && typeof val === 'object' ? pruneYouTubeObject(val) : val;
      }
    });
  } catch {}

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function(input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      // Return empty 200 JSON immediately for ad-break / midroll beacons so YouTube never stalls retrying
      if (AD_ENDPOINT_RX.test(url)) {
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const res = await origFetch.apply(this, arguments);
      if (PLAYER_API_RX.test(url)) {
        try {
          const rawText = await res.clone().text();
          if (rawText && AD_HINT_STR_RX.test(rawText)) {
            const json = origJsonParse(rawText);
            pruneYouTubeObject(json);
            return new Response(JSON.stringify(json), {
              status: res.status,
              statusText: res.statusText,
              headers: res.headers
            });
          }
        } catch {
          return res;
        }
      }
      return res;
    };
  }

  // Also wrap Response.prototype.text & json for any player calls not routed through patched fetch ref
  if (typeof Response !== 'undefined') {
    const origRespJson = Response.prototype.json;
    Response.prototype.json = async function() {
      const data = await origRespJson.apply(this, arguments);
      if (this.url && PLAYER_API_RX.test(this.url) && data && typeof data === 'object') {
        try { pruneYouTubeObject(data); } catch {}
      }
      return data;
    };
  }

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url) {
    this.__lavrayUrl = typeof url === 'string' ? url : String(url || '');
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function() {
    const url = this.__lavrayUrl || '';
    if (AD_ENDPOINT_RX.test(url)) {
      const xhr = this;
      queueMicrotask(() => {
        try {
          Object.defineProperty(xhr, 'readyState', { configurable: true, value: 4 });
          Object.defineProperty(xhr, 'status', { configurable: true, value: 200 });
          Object.defineProperty(xhr, 'responseText', { configurable: true, value: '{}' });
          Object.defineProperty(xhr, 'response', { configurable: true, value: '{}' });
          xhr.dispatchEvent(new Event('readystatechange'));
          xhr.dispatchEvent(new Event('load'));
          xhr.dispatchEvent(new Event('loadend'));
        } catch {}
      });
      return;
    }
    if (PLAYER_API_RX.test(url)) {
      const xhr = this;
      const origDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
      const origRespDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');
      Object.defineProperty(xhr, 'responseText', {
        configurable: true,
        get() {
          const raw = origDesc && origDesc.get ? origDesc.get.call(xhr) : '';
          if (!raw || xhr.readyState !== 4 || !AD_HINT_STR_RX.test(raw)) return raw;
          try {
            const parsed = origJsonParse(raw);
            pruneYouTubeObject(parsed);
            return JSON.stringify(parsed);
          } catch { return raw; }
        }
      });
      Object.defineProperty(xhr, 'response', {
        configurable: true,
        get() {
          const raw = origRespDesc && origRespDesc.get ? origRespDesc.get.call(xhr) : null;
          if (!raw || xhr.readyState !== 4) return raw;
          if (typeof raw === 'string' && AD_HINT_STR_RX.test(raw)) {
            try {
              const parsed = origJsonParse(raw);
              pruneYouTubeObject(parsed);
              return JSON.stringify(parsed);
            } catch { return raw; }
          }
          if (typeof raw === 'object') {
            try { return pruneYouTubeObject(raw); } catch { return raw; }
          }
          return raw;
        }
      });
    }
    return origSend.apply(this, arguments);
  };

  // Fallback zero-delay SSAI guard: clears any dynamically stitched ad in < 30ms & restores mute state
  let prevMuted = null;
  let rafScheduled = false;
  const neutralizeAd = () => {
    rafScheduled = false;
    const player = document.querySelector('#movie_player');
    if (!player) return;
    const skipBtn = document.querySelector(
      '.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button-slot button'
    );
    if (skipBtn) {
      try { skipBtn.click(); } catch {}
    }
    const vid = player.querySelector('video');
    const isAd = player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
    if (isAd && vid) {
      if (prevMuted === null) prevMuted = vid.muted;
      vid.muted = true;
      if (Number.isFinite(vid.duration) && vid.duration > 0.25 && vid.duration < 600) {
        if (vid.currentTime < vid.duration - 0.05) {
          vid.currentTime = vid.duration;
        }
      } else {
        vid.playbackRate = 16;
      }
      if (!rafScheduled) {
        rafScheduled = true;
        requestAnimationFrame(neutralizeAd);
      }
    } else if (vid && prevMuted !== null) {
      vid.muted = prevMuted;
      if (vid.playbackRate > 4) vid.playbackRate = 1;
      prevMuted = null;
    }
  };
  const installDomGuard = () => {
    const target = document.body || document.documentElement;
    if (!target) return;
    const mo = new MutationObserver(neutralizeAd);
    mo.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    target.addEventListener('durationchange', neutralizeAd, true);
    target.addEventListener('loadedmetadata', neutralizeAd, true);
    target.addEventListener('loadstart', neutralizeAd, true);
    window.setInterval(neutralizeAd, 100);
    neutralizeAd();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installDomGuard, { once: true });
  } else {
    installDomGuard();
  }
})();`;

const PRIME_SCRIPTLET = `(() => {
  if (window.__lavrayPrimeShield) return;
  window.__lavrayPrimeShield = true;

  const PRUNE_KEYS = new Set(['cuepointPlaylist', 'adBreaks', 'adPods', 'adSlots', 'adInsertion', 'stitchedAds', 'ssai']);
  function prunePrime(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 10) return obj;
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) prunePrime(obj[i], depth + 1);
      return obj;
    }
    for (const k of Object.keys(obj)) {
      if (PRUNE_KEYS.has(k)) {
        if (Array.isArray(obj[k])) obj[k] = [];
        else delete obj[k];
      } else if (obj[k] && typeof obj[k] === 'object') {
        prunePrime(obj[k], depth + 1);
      }
    }
    return obj;
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function(input) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const res = await origFetch.apply(this, arguments);
      if (/GetPlaybackResources|GetVodPlaybackResources|playback|cuepoint/i.test(url)) {
        try {
          const json = await res.clone().json();
          prunePrime(json);
          return new Response(JSON.stringify(json), { status: res.status, statusText: res.statusText, headers: res.headers });
        } catch { return res; }
      }
      return res;
    };
  }

  const tick = () => {
    const skip = document.querySelector('[class*="ad-skip"], [data-testid="ad-skip-button"], .atvwebplayersdk-ad-skip-button');
    if (skip && skip.offsetParent !== null) skip.click();
    const adTimer = document.querySelector('.atvwebplayersdk-ad-timer, .atvwebplayersdk-ad-countdown, [data-testid="ad-countdown"]');
    if (adTimer && adTimer.offsetParent !== null) {
      const vid = document.querySelector('video');
      if (vid && vid.readyState >= 1 && Number.isFinite(vid.duration) && vid.duration < 300) {
        vid.muted = true;
        vid.playbackRate = 16;
      }
    }
  };
  const install = () => {
    if (!document.body) return;
    new MutationObserver(tick).observe(document.body, { childList: true, subtree: true });
    window.setInterval(tick, 200);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})();`;

const NETFLIX_SCRIPTLET = `(() => {
  if (window.__lavrayNetflixShield) return;
  window.__lavrayNetflixShield = true;

  const PRUNE_KEYS = new Set(['adBreaks', 'ads', 'adBreakLocations', 'adsMetadata', 'auxiliaryAds', 'adPods']);
  function pruneNetflix(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 10) return obj;
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) pruneNetflix(obj[i], depth + 1);
      return obj;
    }
    for (const k of Object.keys(obj)) {
      if (PRUNE_KEYS.has(k)) {
        if (Array.isArray(obj[k])) obj[k] = [];
        else delete obj[k];
      } else if (obj[k] && typeof obj[k] === 'object') {
        pruneNetflix(obj[k], depth + 1);
      }
    }
    return obj;
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function(input) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const res = await origFetch.apply(this, arguments);
      if (/\\/msl|manifest|playback|shakti/i.test(url)) {
        try {
          const json = await res.clone().json();
          pruneNetflix(json);
          return new Response(JSON.stringify(json), { status: res.status, statusText: res.statusText, headers: res.headers });
        } catch { return res; }
      }
      return res;
    };
  }

  const tick = () => {
    const skip = document.querySelector('[data-uia="ad-skip-button"]');
    if (skip && skip.offsetParent !== null) skip.click();
  };
  const install = () => {
    if (!document.body) return;
    new MutationObserver(tick).observe(document.body, { childList: true, subtree: true });
    window.setInterval(tick, 200);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})();`;

const HOTSTAR_SCRIPTLET = `(() => {
  if (window.__lavrayHotstarShield) return;
  window.__lavrayHotstarShield = true;

  // Brave/uBO-style Google IMA SDK shim so players never stall when imasdk.googleapis.com is blocked
  const noop = () => {};
  const AdEvent = {
    Type: {
      ALL_ADS_COMPLETED: 'allAdsCompleted',
      COMPLETE: 'complete',
      CONTENT_PAUSE_REQUESTED: 'contentPauseRequested',
      CONTENT_RESUME_REQUESTED: 'contentResumeRequested',
      LOADED: 'loaded',
      STARTED: 'started'
    }
  };
  const AdErrorEvent = { Type: { AD_ERROR: 'adError' } };
  const AdsManagerLoadedEvent = { Type: { ADS_MANAGER_LOADED: 'adsManagerLoaded' } };
  class StubAdsManager {
    constructor() { this._handlers = {}; }
    addEventListener(type, fn) { (this._handlers[type] = this._handlers[type] || []).push(fn); }
    removeEventListener() {}
    init() {}
    resize() {}
    setVolume() {}
    getRemainingTime() { return 0; }
    destroy() {}
    start() {
      for (const t of [AdEvent.Type.CONTENT_RESUME_REQUESTED, AdEvent.Type.ALL_ADS_COMPLETED]) {
        for (const fn of (this._handlers[t] || [])) { try { fn({ type: t, getAd: () => null }); } catch {} }
      }
    }
  }
  class StubAdsLoader {
    constructor() { this._handlers = {}; }
    addEventListener(type, fn) { (this._handlers[type] = this._handlers[type] || []).push(fn); }
    removeEventListener() {}
    contentComplete() {}
    destroy() {}
    requestAds() {
      const mgr = new StubAdsManager();
      setTimeout(() => {
        for (const fn of (this._handlers[AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED] || [])) {
          try { fn({ getAdsManager: () => mgr }); } catch {}
        }
      }, 0);
    }
  }
  window.google = window.google || {};
  if (!window.google.ima) {
    window.google.ima = {
      AdDisplayContainer: class { initialize() {} destroy() {} },
      AdsLoader: StubAdsLoader,
      AdsRequest: class {},
      AdsRenderingSettings: class {},
      AdEvent,
      AdErrorEvent,
      AdsManagerLoadedEvent,
      ViewMode: { NORMAL: 'normal', FULLSCREEN: 'fullscreen' },
      settings: { setVpaidMode: noop, setLocale: noop }
    };
  }

  const PRUNE_KEYS = new Set(['ads', 'adBreaks', 'adConfig', 'adSlots', 'ssai', 'preroll', 'midroll', 'postroll', 'vast', 'vmap', 'cuePoints']);
  function pruneHotstar(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 10) return obj;
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) pruneHotstar(obj[i], depth + 1);
      return obj;
    }
    for (const k of Object.keys(obj)) {
      if (PRUNE_KEYS.has(k)) {
        if (Array.isArray(obj[k])) obj[k] = [];
        else delete obj[k];
      } else if (obj[k] && typeof obj[k] === 'object') {
        pruneHotstar(obj[k], depth + 1);
      }
    }
    return obj;
  }

  function stripHlsAds(m3u8) {
    const lines = m3u8.split(/\\r?\\n/);
    const out = [];
    let inAd = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^#EXT-X-CUE-OUT/i.test(line)) { inAd = true; continue; }
      if (/^#EXT-X-CUE-IN/i.test(line)) { inAd = false; continue; }
      if (/^#EXT-X-DATERANGE:.*(?:SCTE35|AD|CLASS="com\\.apple\\.hls\\.interstitial")/i.test(line)) continue;
      if (!inAd) out.push(line);
    }
    return out.join('\\n');
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function(input) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const res = await origFetch.apply(this, arguments);
      if (/\\.m3u8(?:\\?|$)/i.test(url)) {
        try {
          const text = await res.clone().text();
          return new Response(stripHlsAds(text), { status: res.status, statusText: res.statusText, headers: res.headers });
        } catch { return res; }
      }
      if (/\\/(?:play|playback|start|v2\\/pages|config)/i.test(url)) {
        try {
          const json = await res.clone().json();
          pruneHotstar(json);
          return new Response(JSON.stringify(json), { status: res.status, statusText: res.statusText, headers: res.headers });
        } catch { return res; }
      }
      return res;
    };
  }
})();`;

export function getScriptletsForUrl(pageUrl: string): string | null {
  try {
    const parsed = new URL(pageUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const platform = detectStreamingPlatform(parsed.hostname);
    if (platform === 'youtube') return YOUTUBE_SCRIPTLET;
    if (platform === 'prime') return PRIME_SCRIPTLET;
    if (platform === 'netflix') return NETFLIX_SCRIPTLET;
    if (platform === 'hotstar') return HOTSTAR_SCRIPTLET;
    return null;
  } catch {
    return null;
  }
}
