import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  systemPreferences: {
    askForMediaAccess: vi.fn(async () => true)
  }
}));

import {
  cleanBrowserUserAgent,
  configureSessionMediaAndFullscreenPermissions,
  isTrustedVoiceOrigin
} from '@main/browser/session-permissions';

type CheckHandler = (
  wc: { getURL: () => string } | null,
  permission: string,
  requestingOrigin: string
) => boolean;

type RequestHandler = (
  wc: { getURL: () => string } | null,
  permission: string,
  callback: (granted: boolean) => void,
  details?: { requestingUrl?: string }
) => void;

function createMockSession() {
  let checkHandler: CheckHandler | null = null;
  let requestHandler: RequestHandler | null = null;
  return {
    setPermissionCheckHandler(fn: CheckHandler) {
      checkHandler = fn;
    },
    setPermissionRequestHandler(fn: RequestHandler) {
      requestHandler = fn;
    },
    check(url: string, permission: string, requestingOrigin = url): boolean {
      if (!checkHandler) throw new Error('checkHandler not installed');
      return checkHandler({ getURL: () => url }, permission, requestingOrigin);
    },
    async request(url: string, permission: string, requestingUrl = url): Promise<boolean> {
      if (!requestHandler) throw new Error('requestHandler not installed');
      return await new Promise<boolean>((resolve) => {
        requestHandler!({ getURL: () => url }, permission, resolve, { requestingUrl });
      });
    }
  };
}

describe('session permissions & streaming compatibility', () => {
  it('strips Electron and LAVRAY tokens from User-Agent while keeping Chromium and Safari tokens', () => {
    const raw =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) lavray-browser/1.0.0 Chrome/134.0.6998.88 Electron/35.1.0 Safari/537.36';
    const cleaned = cleanBrowserUserAgent(raw);
    expect(cleaned).not.toMatch(/Electron\//i);
    expect(cleaned).not.toMatch(/lavray/i);
    expect(cleaned).toContain('Chrome/134.0.6998.88');
    expect(cleaned).toContain('Safari/537.36');
  });

  it('allows fullscreen, pointerLock, and HTTPS mediaKeySystem on streaming origins while scoping mic to trusted LAVRAY UI', async () => {
    const sess = createMockSession();
    configureSessionMediaAndFullscreenPermissions(sess as unknown as Electron.Session, {
      allowTrustedVoiceMic: true
    });

    for (const streamingUrl of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.netflix.com/watch/12345',
      'https://www.primevideo.com/detail/xyz',
      'https://www.hotstar.com/in/shows/abc'
    ]) {
      expect(sess.check(streamingUrl, 'fullscreen')).toBe(true);
      expect(await sess.request(streamingUrl, 'fullscreen')).toBe(true);
      expect(sess.check(streamingUrl, 'pointerLock')).toBe(true);
      expect(await sess.request(streamingUrl, 'pointerLock')).toBe(true);
      expect(sess.check(streamingUrl, 'mediaKeySystem')).toBe(true);
      expect(await sess.request(streamingUrl, 'mediaKeySystem')).toBe(true);

      // Untrusted external origins must NOT receive microphone or geolocation permissions
      expect(sess.check(streamingUrl, 'media')).toBe(false);
      expect(await sess.request(streamingUrl, 'media')).toBe(false);
      expect(sess.check(streamingUrl, 'geolocation')).toBe(false);
      expect(await sess.request(streamingUrl, 'geolocation')).toBe(false);
    }

    // Trusted LAVRAY UI retains voice microphone permission
    expect(isTrustedVoiceOrigin('file:///app/index.html')).toBe(true);
    expect(sess.check('file:///app/index.html', 'media')).toBe(true);
    expect(await sess.request('file:///app/index.html', 'media')).toBe(true);
    // Embedded third-party frame inside trusted UI cannot steal voice microphone permission
    expect(sess.check('file:///app/index.html', 'media', 'https://evil.example')).toBe(false);
  });

  it('allows fullscreen/mediaKeySystem in private sessions without granting microphone access', async () => {
    const privateSess = createMockSession();
    configureSessionMediaAndFullscreenPermissions(privateSess as unknown as Electron.Session, {
      allowTrustedVoiceMic: false
    });

    expect(privateSess.check('https://www.youtube.com/', 'fullscreen')).toBe(true);
    expect(await privateSess.request('https://www.youtube.com/', 'fullscreen')).toBe(true);
    expect(privateSess.check('https://www.netflix.com/', 'mediaKeySystem')).toBe(true);
    expect(privateSess.check('file:///app/index.html', 'media')).toBe(false);
    expect(await privateSess.request('file:///app/index.html', 'media')).toBe(false);
  });
});
