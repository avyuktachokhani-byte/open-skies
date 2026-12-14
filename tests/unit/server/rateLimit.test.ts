import { describe, expect, it } from 'vitest';
import { ConnectionLimiter, MESSAGE_LIMITS, STRIKE_LIMIT, TokenBucket, TOTAL_LIMIT } from '@/server/rateLimit';

describe('TokenBucket', () => {
  it('allows a burst of `capacity`, then refills at the configured rate', () => {
    const bucket = new TokenBucket(2, 5, 0);
    for (let i = 0; i < 5; i += 1) {
      expect(bucket.take(0)).toBe(true);
    }
    expect(bucket.take(0)).toBe(false);
    expect(bucket.take(499)).toBe(false);
    expect(bucket.take(500)).toBe(true);
    expect(bucket.take(500)).toBe(false);
    // Two seconds later four tokens are back; it never holds more than its capacity.
    expect(bucket.available(2500)).toBeCloseTo(4, 9);
    expect(bucket.available(60_000)).toBe(5);
  });

  it('a refused take costs nothing', () => {
    const bucket = new TokenBucket(1, 1, 0);
    expect(bucket.take(0)).toBe(true);
    for (let i = 0; i < 100; i += 1) {
      expect(bucket.take(10)).toBe(false);
    }
    expect(bucket.take(1000)).toBe(true);
  });

  it('survives a clock that steps backwards', () => {
    const bucket = new TokenBucket(1, 2, 10_000);
    expect(bucket.take(10_000)).toBe(true);
    expect(bucket.take(5_000)).toBe(true);
    expect(bucket.take(5_000)).toBe(false);
    expect(bucket.take(6_000)).toBe(true);
  });
});

describe('limits per connection', () => {
  it('are the ones the product specifies', () => {
    expect(MESSAGE_LIMITS.state[0]).toBe(20);
    expect(MESSAGE_LIMITS.chat).toEqual([1, 5]);
    // One "Everyone go to…" per five seconds, no burst.
    expect(MESSAGE_LIMITS.goto).toEqual([0.2, 1]);
  });

  it('a client sending states at 15 Hz for a minute is never limited', () => {
    const limiter = new ConnectionLimiter(0);
    for (let i = 0; i < 15 * 60; i += 1) {
      const now = (i * 1000) / 15;
      expect(limiter.frame(now)).toBe('ok');
      expect(limiter.message('state', now)).toBe('ok');
    }
  });

  it('states above 20 per second are refused, and the sustained rate that gets through is 20/s', () => {
    const limiter = new ConnectionLimiter(0);
    let accepted = 0;
    // 30 per second for 2 s: few enough refusals that the connection is not yet considered abusive.
    for (let i = 0; i < 60; i += 1) {
      if (limiter.message('state', (i * 1000) / 30) === 'ok') {
        accepted += 1;
      }
    }
    // The burst allowance (30) plus 2 s × 20/s refill covers all 60…
    expect(accepted).toBe(60);
    // …but not a sustained 30/s: over the next 10 s only 20/s gets through.
    accepted = 0;
    for (let i = 60; i < 360; i += 1) {
      if (limiter.message('state', (i * 1000) / 30) === 'ok') {
        accepted += 1;
      }
    }
    expect(accepted).toBeGreaterThanOrEqual(200);
    expect(accepted).toBeLessThanOrEqual(215);
  });

  it('chat: five at once, then one per second', () => {
    const limiter = new ConnectionLimiter(0);
    const verdicts = Array.from({ length: 7 }, () => limiter.message('chat', 0));
    expect(verdicts).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'limited', 'limited']);
    expect(limiter.message('chat', 1000)).toBe('ok');
    expect(limiter.message('chat', 1500)).toBe('limited');
  });

  it('goto: one per five seconds', () => {
    const limiter = new ConnectionLimiter(0);
    expect(limiter.message('goto', 0)).toBe('ok');
    expect(limiter.message('goto', 4999)).toBe('limited');
    expect(limiter.message('goto', 5000)).toBe('ok');
  });

  it('runs out of patience: after the strike allowance every violation is abusive', () => {
    const limiter = new ConnectionLimiter(0);
    const verdicts: string[] = [];
    for (let i = 0; i < STRIKE_LIMIT[1] + 5; i += 1) {
      verdicts.push(limiter.strike(0));
    }
    expect(verdicts.filter((v) => v === 'limited')).toHaveLength(STRIKE_LIMIT[1]);
    expect(verdicts.slice(STRIKE_LIMIT[1])).toEqual(new Array(5).fill('abusive'));
    // Patience comes back slowly.
    expect(limiter.strike(1000)).toBe('limited');
  });

  it('a flood of frames of any kind exhausts the total allowance and then the strikes', () => {
    const limiter = new ConnectionLimiter(0);
    const verdicts = Array.from({ length: TOTAL_LIMIT[1] + STRIKE_LIMIT[1] + 1 }, () => limiter.frame(0));
    expect(verdicts.slice(0, TOTAL_LIMIT[1]).every((v) => v === 'ok')).toBe(true);
    expect(verdicts[TOTAL_LIMIT[1]]).toBe('limited');
    expect(verdicts[verdicts.length - 1]).toBe('abusive');
  });
});
