/**
 * Token bucket: `capacity` tokens at most, refilled continuously at `ratePerSecond`.
 * Time is passed in, so the bucket is deterministic under test.
 */
export class TokenBucket {
  private tokens: number;
  private updatedAt: number;

  constructor(
    readonly ratePerSecond: number,
    readonly capacity: number,
    now: number,
  ) {
    this.tokens = capacity;
    this.updatedAt = now;
  }

  /** Takes `cost` tokens if available. Returns false (and takes nothing) otherwise. */
  take(now: number, cost = 1): boolean {
    this.refill(now);
    if (this.tokens < cost) {
      return false;
    }
    this.tokens -= cost;
    return true;
  }

  available(now: number): number {
    this.refill(now);
    return this.tokens;
  }

  private refill(now: number): void {
    const elapsed = now - this.updatedAt;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + (elapsed / 1000) * this.ratePerSecond);
      this.updatedAt = now;
    } else if (elapsed < 0) {
      // The clock went backwards (never with a monotonic source); restart the interval.
      this.updatedAt = now;
    }
  }
}

export type MessageClass = 'state' | 'chat' | 'goto' | 'aircraft' | 'ping';

/** Per-connection limits, one bucket per message class: [tokens per second, burst]. */
export const MESSAGE_LIMITS: Readonly<Record<MessageClass, readonly [number, number]>> = {
  // Clients send 15 per second; the headroom absorbs frames bunched up by the network.
  state: [20, 30],
  chat: [1, 5],
  // One "Everyone go to…" every five seconds.
  goto: [0.2, 1],
  aircraft: [1, 3],
  ping: [2, 5],
};

/** Every frame of a connection, whatever its type. */
export const TOTAL_LIMIT: readonly [number, number] = [60, 120];

/**
 * Tolerance for misbehaviour. Every over-limit or invalid frame costs one strike; a connection
 * that runs out is closed. Refills slowly, so an occasional glitch is forgiven.
 */
export const STRIKE_LIMIT: readonly [number, number] = [2, 30];

export type LimitVerdict = 'ok' | 'limited' | 'abusive';

/** The rate-limit state of one connection. */
export class ConnectionLimiter {
  private readonly classes: Record<MessageClass, TokenBucket>;
  private readonly total: TokenBucket;
  private readonly strikes: TokenBucket;

  constructor(now: number) {
    const bucket = ([rate, burst]: readonly [number, number]) => new TokenBucket(rate, burst, now);
    this.classes = {
      state: bucket(MESSAGE_LIMITS.state),
      chat: bucket(MESSAGE_LIMITS.chat),
      goto: bucket(MESSAGE_LIMITS.goto),
      aircraft: bucket(MESSAGE_LIMITS.aircraft),
      ping: bucket(MESSAGE_LIMITS.ping),
    };
    this.total = bucket(TOTAL_LIMIT);
    this.strikes = bucket(STRIKE_LIMIT);
  }

  /** Accounts for one received frame of any kind. */
  frame(now: number): LimitVerdict {
    return this.total.take(now) ? 'ok' : this.strike(now);
  }

  /** Accounts for one valid message of a class. */
  message(kind: MessageClass, now: number): LimitVerdict {
    return this.classes[kind].take(now) ? 'ok' : this.strike(now);
  }

  /** Records a violation (invalid frame, message out of turn). */
  strike(now: number): Exclude<LimitVerdict, 'ok'> {
    return this.strikes.take(now) ? 'limited' : 'abusive';
  }
}
