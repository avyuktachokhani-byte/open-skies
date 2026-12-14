import { describe, expect, it } from 'vitest';
import type { WorldKeys } from '@/lib/config';
import {
  GOOGLE_KEY_ENV,
  ION_TOKEN_ENV,
  PROVIDER_FAILURE_RULE,
  TILESET_FAILURE_RULE,
  TileFailureTracker,
  failoverNotice,
  isModeAvailable,
  nextMode,
  sceneryBanner,
  selectInitialMode,
} from '@/engine/world/modes';

const NONE: WorldKeys = { googleKey: null, ionToken: null };
const GOOGLE: WorldKeys = { googleKey: 'g-key', ionToken: null };
const ION: WorldKeys = { googleKey: null, ionToken: 'ion-token' };
const BOTH: WorldKeys = { googleKey: 'g-key', ionToken: 'ion-token' };

describe('selectInitialMode', () => {
  it('prefers google, then ion, then offline', () => {
    expect(selectInitialMode(BOTH)).toBe('google');
    expect(selectInitialMode(GOOGLE)).toBe('google');
    expect(selectInitialMode(ION)).toBe('ion');
    expect(selectInitialMode(NONE)).toBe('offline');
  });

  it('honours a test override when that mode has its key', () => {
    expect(selectInitialMode(BOTH, 'offline')).toBe('offline');
    expect(selectInitialMode(BOTH, 'ion')).toBe('ion');
    expect(selectInitialMode(BOTH, 'google')).toBe('google');
    expect(selectInitialMode(NONE, 'offline')).toBe('offline');
  });

  it('ignores an override for a mode whose key is missing', () => {
    expect(selectInitialMode(NONE, 'google')).toBe('offline');
    expect(selectInitialMode(NONE, 'ion')).toBe('offline');
    expect(selectInitialMode(ION, 'google')).toBe('ion');
    expect(selectInitialMode(GOOGLE, 'ion')).toBe('google');
  });
});

describe('isModeAvailable / nextMode', () => {
  it('offline is always available', () => {
    expect(isModeAvailable('offline', NONE)).toBe(true);
    expect(isModeAvailable('google', NONE)).toBe(false);
    expect(isModeAvailable('ion', NONE)).toBe(false);
    expect(isModeAvailable('google', GOOGLE)).toBe(true);
    expect(isModeAvailable('ion', ION)).toBe(true);
  });

  it('google falls back to ion when a token exists, else straight to offline', () => {
    expect(nextMode('google', BOTH)).toBe('ion');
    expect(nextMode('google', GOOGLE)).toBe('offline');
  });

  it('ion falls back to offline and never back up to google', () => {
    expect(nextMode('ion', BOTH)).toBe('offline');
    expect(nextMode('ion', ION)).toBe('offline');
  });

  it('offline has nowhere to go', () => {
    expect(nextMode('offline', BOTH)).toBeNull();
    expect(nextMode('offline', NONE)).toBeNull();
  });
});

describe('failoverNotice', () => {
  it('explains a rejected Google key and names what to check', () => {
    const notice = failoverNotice('google', 'ion', { kind: 'root', statusCode: 403 });
    expect(notice.from).toBe('google');
    expect(notice.to).toBe('ion');
    expect(notice.message).toContain('Google Maps key was rejected');
    expect(notice.message).toContain('Map Tiles API');
    expect(notice.message).toContain('allowed referrer');
    expect(notice.message).toContain('Switched to Cesium ion terrain and satellite imagery.');
  });

  it('treats 400 and 401 like a rejected credential too', () => {
    for (const statusCode of [400, 401]) {
      expect(failoverNotice('google', 'offline', { kind: 'root', statusCode }).message).toContain('was rejected');
    }
    expect(failoverNotice('ion', 'offline', { kind: 'root', statusCode: 401 }).message).toContain(
      'Cesium ion token was rejected',
    );
  });

  it('explains an exhausted quota', () => {
    const notice = failoverNotice('google', 'offline', { kind: 'root', statusCode: 429 });
    expect(notice.message).toContain('quota');
    expect(notice.message).toContain('Switched to the built-in offline globe.');
  });

  it('explains a network failure when there was no HTTP response', () => {
    const notice = failoverNotice('ion', 'offline', { kind: 'root', statusCode: null });
    expect(notice.message).toContain('Cesium ion could not be reached');
    expect(notice.message).toContain('internet connection');
  });

  it('explains server errors, timeouts and persistent tile failures', () => {
    expect(failoverNotice('google', 'ion', { kind: 'root', statusCode: 503 }).message).toContain('server error (503)');
    expect(failoverNotice('google', 'ion', { kind: 'timeout' }).message).toContain('did not respond in time');
    expect(failoverNotice('google', 'ion', { kind: 'tiles' }).message).toContain('stopped loading');
  });

  it('keeps the earlier explanation when one failover follows another', () => {
    const first = failoverNotice('google', 'ion', { kind: 'root', statusCode: 403 });
    const second = failoverNotice('ion', 'offline', { kind: 'root', statusCode: null }, first);
    expect(second.from).toBe('google');
    expect(second.to).toBe('offline');
    expect(second.message.startsWith(first.message)).toBe(true);
    expect(second.message).toContain('Cesium ion could not be reached');
    expect(second.message.endsWith('Switched to the built-in offline globe.')).toBe(true);
  });

  it('never leaks technical jargon', () => {
    const causes = [
      { kind: 'root', statusCode: 403 },
      { kind: 'root', statusCode: null },
      { kind: 'timeout' },
      { kind: 'tiles' },
    ] as const;
    for (const cause of causes) {
      const { message } = failoverNotice('google', 'offline', cause);
      expect(message).not.toMatch(/undefined|null|NaN|\[object|tileset|root\.json/);
    }
  });
});

describe('TileFailureTracker', () => {
  it('trips after the threshold of failures inside the window', () => {
    const tracker = new TileFailureTracker({ threshold: 5, windowMs: 10_000 });
    for (let i = 0; i < 4; i += 1) {
      expect(tracker.recordFailure(i * 100)).toBe(false);
    }
    expect(tracker.tripped).toBe(false);
    expect(tracker.recordFailure(400)).toBe(true);
    expect(tracker.tripped).toBe(true);
  });

  it('a success in between clears the count', () => {
    const tracker = new TileFailureTracker({ threshold: 5, windowMs: 10_000 });
    for (let round = 0; round < 20; round += 1) {
      for (let i = 0; i < 4; i += 1) {
        expect(tracker.recordFailure(round * 1000 + i)).toBe(false);
      }
      tracker.recordSuccess();
    }
    expect(tracker.tripped).toBe(false);
  });

  it('failures spread wider than the window do not trip', () => {
    const tracker = new TileFailureTracker({ threshold: 5, windowMs: 10_000 });
    for (let i = 0; i < 100; i += 1) {
      // One failure every 3 s: at most 4 inside any 10 s window.
      expect(tracker.recordFailure(i * 3000)).toBe(false);
    }
  });

  it('stays tripped once tripped', () => {
    const tracker = new TileFailureTracker({ threshold: 2, windowMs: 1000 });
    tracker.recordFailure(0);
    tracker.recordFailure(1);
    tracker.recordSuccess();
    expect(tracker.tripped).toBe(true);
    expect(tracker.recordFailure(50_000)).toBe(true);
  });

  it('ships sane default rules', () => {
    expect(TILESET_FAILURE_RULE.threshold).toBeGreaterThanOrEqual(8);
    expect(PROVIDER_FAILURE_RULE.threshold).toBeGreaterThan(TILESET_FAILURE_RULE.threshold);
    const tracker = new TileFailureTracker(TILESET_FAILURE_RULE);
    let tripped = false;
    // A dead network fails every tile request: the tracker must trip within its window.
    for (let i = 0; i < TILESET_FAILURE_RULE.threshold; i += 1) {
      tripped = tracker.recordFailure(i * 200);
    }
    expect(tripped).toBe(true);
  });
});

describe('sceneryBanner', () => {
  it('shows nothing when Google scenery is active', () => {
    expect(sceneryBanner('google', { google: true, ion: true }, null)).toBeNull();
    expect(sceneryBanner('google', { google: true, ion: false }, null)).toBeNull();
  });

  it('names both missing keys in offline mode and says scenery is off', () => {
    const banner = sceneryBanner('offline', { google: false, ion: false }, null);
    expect(banner).not.toBeNull();
    expect(banner?.title).toBe('Photorealistic scenery is off');
    expect(banner?.missingKeys).toEqual([GOOGLE_KEY_ENV, ION_TOKEN_ENV]);
    expect(banner?.body).toContain('Neither a Google Maps key nor a Cesium ion token');
    expect(banner?.body).toContain('offline globe');
  });

  it('explains ion mode without a Google key', () => {
    const banner = sceneryBanner('ion', { google: false, ion: true }, null);
    expect(banner?.missingKeys).toEqual([GOOGLE_KEY_ENV]);
    expect(banner?.body).toContain('No Google Maps key');
  });

  it('shows the failover reason when keys exist but the mode failed', () => {
    const notice = failoverNotice('google', 'offline', { kind: 'root', statusCode: 403 });
    const banner = sceneryBanner('offline', { google: true, ion: false }, notice);
    expect(banner?.title).toBe('Photorealistic scenery is unavailable');
    expect(banner?.body).toContain(notice.message);
    expect(banner?.missingKeys).toEqual([ION_TOKEN_ENV]);

    const ionBanner = sceneryBanner('ion', { google: true, ion: true }, failoverNotice('google', 'ion', { kind: 'tiles' }));
    expect(ionBanner?.body).toContain('stopped loading');
    expect(ionBanner?.missingKeys).toEqual([]);
  });
});
