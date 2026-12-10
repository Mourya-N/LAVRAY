import { systemPreferences } from 'electron';

export interface SessionPermissionOptions {
  /** Allow microphone ('media') access strictly for trusted LAVRAY UI origins. */
  allowTrustedVoiceMic?: boolean;
}

const STREAMING_WEB_SCHEMES = new Set(['https:', 'http:', 'file:', 'about:']);

export function isTrustedVoiceOrigin(url: string): boolean {
  return (
    url.startsWith('file://') ||
    url.startsWith('http://127.0.0.1') ||
    url.startsWith('http://localhost')
  );
}

function hasSupportedWebScheme(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return STREAMING_WEB_SCHEMES.has(parsed.protocol);
  } catch {
    return url.startsWith('about:');
  }
}

function hasSecureMediaKeyOrigin(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

/**
 * Strip Electron / app-brand User-Agent tokens so streaming services recognize
 * LAVRAY Browser as standard Chromium without breaking player UI controls.
 */
export function cleanBrowserUserAgent(ua: string): string {
  return ua
    .replace(/\s+(?:lavray(?:[\s_-]?browser)?|electron)\/[^\s]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Configure session permission checks/requests for HTML5 video fullscreen,
 * pointer lock, EME mediaKeySystem negotiation, and strict local voice-mic scoping.
 */
export function configureSessionMediaAndFullscreenPermissions(
  sess: Electron.Session,
  opts: SessionPermissionOptions = {}
): void {
  const allowTrustedVoiceMic = opts.allowTrustedVoiceMic === true;

  sess.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
    const targetUrl = requestingOrigin || wc?.getURL() || '';
    if (permission === 'fullscreen' || permission === 'pointerLock') {
      return hasSupportedWebScheme(targetUrl);
    }
    if (permission === 'mediaKeySystem') {
      return hasSecureMediaKeyOrigin(targetUrl);
    }
    if (permission === 'media') {
      if (!allowTrustedVoiceMic || !wc) return false;
      const wcUrl = wc.getURL();
      return (
        isTrustedVoiceOrigin(wcUrl) &&
        (!requestingOrigin || isTrustedVoiceOrigin(requestingOrigin))
      );
    }
    return false;
  });

  sess.setPermissionRequestHandler((wc, permission, callback, details) => {
    const targetUrl =
      (details && 'requestingUrl' in details && typeof details.requestingUrl === 'string'
        ? details.requestingUrl
        : '') ||
      wc?.getURL() ||
      '';

    if (permission === 'fullscreen' || permission === 'pointerLock') {
      callback(hasSupportedWebScheme(targetUrl));
      return;
    }

    if (permission === 'mediaKeySystem') {
      callback(hasSecureMediaKeyOrigin(targetUrl));
      return;
    }

    if (permission === 'media') {
      const wcUrl = wc?.getURL() || '';
      const isTrustedUi =
        allowTrustedVoiceMic &&
        isTrustedVoiceOrigin(wcUrl) &&
        (!targetUrl || isTrustedVoiceOrigin(targetUrl));
      if (!isTrustedUi) {
        callback(false);
        return;
      }
      if (process.platform === 'darwin') {
        void systemPreferences
          .askForMediaAccess('microphone')
          .then((granted) => callback(granted))
          .catch(() => callback(false));
        return;
      }
      callback(true);
      return;
    }

    callback(false);
  });
}
