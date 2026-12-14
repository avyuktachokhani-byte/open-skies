import { describe, expect, it } from 'vitest';
import {
  IMAGERY_FAILURE_RULE,
  TERRAIN_FAILURE_RULE,
  TileFailureTracker,
  imageryNotice,
  offlineNotice,
  sceneryBanner,
  selectInitialVariant,
  type FailureCause,
} from '@/engine/world/modes';

const CAUSES: FailureCause[] = [
  { kind: 'unreachable', statusCode: null },
  { kind: 'unreachable', statusCode: 403 },
  { kind: 'unreachable', statusCode: 429 },
  { kind: 'unreachable', statusCode: 503 },
  { kind: 'timeout' },
  { kind: 'tiles' },
];

describe('selectInitialVariant', () => {
  it('starts the open world unless a test asks for something else', () => {
    expect(selectInitialVariant()).toBe('open');
    expect(selectInitialVariant(null)).toBe('open');
    expect(selectInitialVariant('offline')).toBe('offline');
    expect(selectInitialVariant('fixture')).toBe('fixture');
  });
});

describe('failover notices', () => {
  it('describe each cause differently and in plain language', () => {
    const messages = CAUSES.map((cause) => offlineNotice(cause).message);
    expect(new Set(messages).size).toBe(CAUSES.length);
    expect(offlineNotice({ kind: 'unreachable', statusCode: null }).message).toBe(
      'The terrain server could not be reached. Check your internet connection.',
    );
    expect(offlineNotice({ kind: 'unreachable', statusCode: 429 }).message).toContain('limiting requests');
    expect(offlineNotice({ kind: 'unreachable', statusCode: 503 }).message).toContain('(503)');
    expect(offlineNotice({ kind: 'unreachable', statusCode: 403 }).message).toContain('refused');
    expect(offlineNotice({ kind: 'timeout' }).message).toContain('did not respond in time');
    expect(offlineNotice({ kind: 'tiles' }).message).toContain('kept failing');
  });

  it('never mention keys, tokens, accounts or vendors', () => {
    for (const cause of CAUSES) {
      for (const notice of [offlineNotice(cause), imageryNotice(cause)]) {
        const banner = sceneryBanner(notice.kind === 'offline' ? 'offline' : 'open', notice);
        const text = `${notice.message} ${banner?.title} ${banner?.body} ${banner?.chip}`;
        expect(text).not.toMatch(/key|token|account|google|cesium|\bion\b|\bapi\b/i);
      }
    }
  });

  it('say which part was lost', () => {
    expect(offlineNotice({ kind: 'tiles' })).toMatchObject({ kind: 'offline', cause: { kind: 'tiles' } });
    expect(imageryNotice({ kind: 'tiles' })).toMatchObject({ kind: 'imagery' });
    expect(imageryNotice({ kind: 'timeout' }).message).toContain('satellite imagery');
  });
});

describe('TileFailureTracker', () => {
  it('trips after `threshold` failures inside the window', () => {
    const tracker = new TileFailureTracker({ threshold: 3, windowMs: 1000 });
    expect(tracker.recordFailure(0)).toBe(false);
    expect(tracker.recordFailure(100)).toBe(false);
    expect(tracker.tripped).toBe(false);
    expect(tracker.recordFailure(200)).toBe(true);
    expect(tracker.tripped).toBe(true);
  });

  it('forgets failures that fall out of the window', () => {
    const tracker = new TileFailureTracker({ threshold: 3, windowMs: 1000 });
    tracker.recordFailure(0);
    tracker.recordFailure(600);
    expect(tracker.recordFailure(1200)).toBe(false);
    expect(tracker.recordFailure(1700)).toBe(false);
    expect(tracker.recordFailure(1900)).toBe(true);
  });

  it('a success in between clears the count, so occasional missing tiles never trip it', () => {
    const tracker = new TileFailureTracker({ threshold: 3, windowMs: 1000 });
    for (let i = 0; i < 50; i += 1) {
      expect(tracker.recordFailure(i * 10)).toBe(false);
      expect(tracker.recordFailure(i * 10 + 1)).toBe(false);
      tracker.recordSuccess();
    }
    expect(tracker.tripped).toBe(false);
  });

  it('stays tripped once tripped', () => {
    const tracker = new TileFailureTracker({ threshold: 2, windowMs: 1000 });
    tracker.recordFailure(0);
    tracker.recordFailure(1);
    tracker.recordSuccess();
    expect(tracker.tripped).toBe(true);
    expect(tracker.recordFailure(5000)).toBe(true);
  });

  it('the shipped rules need a burst, not a single failure', () => {
    expect(TERRAIN_FAILURE_RULE.threshold).toBeGreaterThanOrEqual(4);
    expect(IMAGERY_FAILURE_RULE.threshold).toBeGreaterThan(TERRAIN_FAILURE_RULE.threshold);
    expect(TERRAIN_FAILURE_RULE.windowMs).toBeGreaterThanOrEqual(10_000);
  });
});

describe('sceneryBanner', () => {
  it('shows nothing while the open world is complete', () => {
    expect(sceneryBanner('open', null)).toBeNull();
  });

  it('explains a failover to the offline globe and offers a retry', () => {
    const banner = sceneryBanner('offline', offlineNotice({ kind: 'unreachable', statusCode: null }));
    expect(banner).toEqual({
      title: 'Real scenery is unavailable',
      body:
        'The terrain server could not be reached. Check your internet connection. ' +
        'You are flying over a low-detail globe with flat terrain and no buildings.',
      chip: 'Scenery: offline globe',
      canRetry: true,
    });
  });

  it('labels an offline world that was asked for, without a retry', () => {
    const banner = sceneryBanner('offline', null);
    expect(banner?.title).toBe('Offline scenery');
    expect(banner?.canRetry).toBe(false);
  });

  it('keeps the world open when only the imagery is lost', () => {
    const banner = sceneryBanner('open', imageryNotice({ kind: 'tiles' }));
    expect(banner?.title).toBe('Satellite imagery is unavailable');
    expect(banner?.body).toContain('terrain and everything else work normally');
    expect(banner?.canRetry).toBe(true);
  });
});
