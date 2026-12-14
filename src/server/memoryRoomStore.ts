import type { RoomRecord } from './roomLogic';
import { LOG_CAPACITY, type RoomStore, type RoomWrite } from './roomStore';

interface StoredRoom {
  /** Kept serialised, like Redis does, so no caller can mutate stored state by reference. */
  json: string;
  version: number;
  expiresAt: number;
  log: string[];
}

/**
 * RoomStore for a single process: local development without Redis, and unit tests.
 * Mirrors the Redis store's behaviour, including expiry and asynchronous channel delivery.
 */
export class MemoryRoomStore implements RoomStore {
  readonly kind = 'memory';
  private readonly rooms = new Map<string, StoredRoom>();
  private readonly publicCodes = new Set<string>();
  private readonly listeners = new Map<string, Set<(message: string) => void>>();
  private readonly counters = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  private live(code: string): StoredRoom | null {
    const room = this.rooms.get(code);
    if (!room) {
      return null;
    }
    if (room.expiresAt <= this.now()) {
      this.rooms.delete(code);
      return null;
    }
    return room;
  }

  async read(code: string): Promise<RoomRecord | null> {
    const room = this.live(code);
    return room ? (JSON.parse(room.json) as RoomRecord) : null;
  }

  async write(write: RoomWrite): Promise<boolean> {
    const current = this.live(write.code);
    if ((current?.version ?? 0) !== write.expectedVersion) {
      return false;
    }
    if (write.next === null) {
      this.rooms.delete(write.code);
      this.publicCodes.delete(write.code);
    } else {
      const log = current?.log ?? [];
      log.push(...write.log);
      if (log.length > LOG_CAPACITY) {
        log.splice(0, log.length - LOG_CAPACITY);
      }
      this.rooms.set(write.code, {
        json: JSON.stringify(write.next),
        version: write.next.v,
        expiresAt: this.now() + write.ttlMs,
        log,
      });
      if (write.publicChange === 'add') {
        this.publicCodes.add(write.code);
      } else if (write.publicChange === 'remove') {
        this.publicCodes.delete(write.code);
      }
    }
    if (write.publish !== null) {
      this.deliver(write.code, write.publish);
    }
    return true;
  }

  async readLog(code: string): Promise<string[]> {
    return [...(this.live(code)?.log ?? [])];
  }

  async publish(code: string, message: string): Promise<void> {
    this.deliver(code, message);
  }

  private deliver(code: string, message: string): void {
    const listeners = this.listeners.get(code);
    if (!listeners || listeners.size === 0) {
      return;
    }
    // Like a network channel: never re-entrant, always after the publisher's own turn.
    queueMicrotask(() => {
      for (const listener of [...listeners]) {
        listener(message);
      }
    });
  }

  async subscribe(code: string, listener: (message: string) => void): Promise<() => Promise<void>> {
    let set = this.listeners.get(code);
    if (!set) {
      set = new Set();
      this.listeners.set(code, set);
    }
    set.add(listener);
    return async () => {
      const current = this.listeners.get(code);
      if (current) {
        current.delete(listener);
        if (current.size === 0) {
          this.listeners.delete(code);
        }
      }
    };
  }

  async listPublic(limit: number): Promise<RoomRecord[]> {
    const rooms: RoomRecord[] = [];
    for (const code of [...this.publicCodes]) {
      const room = this.live(code);
      if (room) {
        rooms.push(JSON.parse(room.json) as RoomRecord);
      } else {
        this.publicCodes.delete(code);
      }
    }
    return rooms.sort((a, b) => b.created - a.created).slice(0, limit);
  }

  async hit(key: string, windowMs: number): Promise<number> {
    const now = this.now();
    const counter = this.counters.get(key);
    if (!counter || counter.resetAt <= now) {
      if (this.counters.size > 10_000) {
        for (const [k, c] of this.counters) {
          if (c.resetAt <= now) {
            this.counters.delete(k);
          }
        }
      }
      this.counters.set(key, { count: 1, resetAt: now + windowMs });
      return 1;
    }
    counter.count += 1;
    return counter.count;
  }

  async close(): Promise<void> {
    this.rooms.clear();
    this.publicCodes.clear();
    this.listeners.clear();
    this.counters.clear();
  }
}
