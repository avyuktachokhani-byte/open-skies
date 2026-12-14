import { describe, expect, it } from 'vitest';
import { BACKOFF_CAP_MS, backoffDelay } from '@/engine/net/backoff';
import { resolveWsUrl } from '@/engine/net/url';

describe('backoffDelay', () => {
  it('doubles from 250 ms and is capped at 10 s (upper edge of the jitter range)', () => {
    const upper = Array.from({ length: 10 }, (_, attempt) => backoffDelay(attempt, 1));
    expect(upper).toEqual([250, 500, 1000, 2000, 4000, 8000, 10_000, 10_000, 10_000, 10_000]);
    expect(BACKOFF_CAP_MS).toBe(10_000);
  });

  it('jitter spreads each delay over the upper half of its step', () => {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const low = backoffDelay(attempt, 0);
      const high = backoffDelay(attempt, 1);
      expect(low).toBe(high / 2);
      const mid = backoffDelay(attempt, 0.5);
      expect(mid).toBe((low + high) / 2);
    }
  });

  it('the first retry comes within a quarter of a second', () => {
    expect(backoffDelay(0, 0)).toBe(125);
    expect(backoffDelay(0, 0.999)).toBeLessThan(250);
  });

  it('is well-behaved for absurd inputs', () => {
    expect(backoffDelay(-3, 0.5)).toBe(backoffDelay(0, 0.5));
    expect(backoffDelay(5000, 1)).toBe(10_000);
    expect(backoffDelay(3, 7)).toBe(2000);
    expect(backoffDelay(3, -1)).toBe(1000);
  });
});

describe('resolveWsUrl', () => {
  it('uses the page origin at /api/ws, wss on https pages', () => {
    expect(resolveWsUrl(undefined, { protocol: 'https:', host: 'open-skies.example' })).toBe('wss://open-skies.example/api/ws');
    expect(resolveWsUrl('', { protocol: 'http:', host: 'localhost:3000' })).toBe('ws://localhost:3000/api/ws');
  });

  it('prefers NEXT_PUBLIC_WS_URL when set', () => {
    expect(resolveWsUrl(' ws://localhost:3101 ', { protocol: 'http:', host: 'localhost:3000' })).toBe('ws://localhost:3101');
  });
});
