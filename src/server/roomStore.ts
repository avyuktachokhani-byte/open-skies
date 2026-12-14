import type { RoomRecord } from './roomLogic';

/** One atomic change of a room. */
export interface RoomWrite {
  code: string;
  /** Version the stored room must have for the write to apply; 0 = the room must not exist. */
  expectedVersion: number;
  /** The new record (its `v` is the new version), or null to delete the room. */
  next: RoomRecord | null;
  /** The room expires this long after the write unless written again. */
  ttlMs: number;
  /** Message for the room's channel, sent only if the write applies. */
  publish: string | null;
  /** Chat / goto events (JSON) to append to the room's backlog. */
  log: string[];
  /** Add the room to, or remove it from, the public list. */
  publicChange: 'add' | 'remove' | null;
}

/**
 * Storage and messaging shared by all instances of the room server. Deliberately small: the
 * rules live in roomLogic.ts and reach the store as compare-and-swap writes, so the 16-seat cap,
 * unique room codes and host hand-over hold however many instances race.
 *
 * Implementations: RedisRoomStore (production, any number of instances) and MemoryRoomStore
 * (one process: local development and unit tests).
 */
export interface RoomStore {
  readonly kind: 'redis' | 'memory';
  read(code: string): Promise<RoomRecord | null>;
  /** Applies the write if the room is at `expectedVersion`. Returns false on a version conflict. */
  write(write: RoomWrite): Promise<boolean>;
  /** The room's backlog of chat / goto events (JSON), oldest first. */
  readLog(code: string): Promise<string[]>;
  /** Sends a transient message (a state batch) on the room's channel. */
  publish(code: string, message: string): Promise<void>;
  /** Listens on the room's channel. Resolves once listening; the returned function stops it. */
  subscribe(code: string, listener: (message: string) => void): Promise<() => Promise<void>>;
  /** Newest public rooms that still exist. */
  listPublic(limit: number): Promise<RoomRecord[]>;
  /** Counts an event for `key` in a fixed window and returns the count so far in that window. */
  hit(key: string, windowMs: number): Promise<number>;
  close(): Promise<void>;
}

/** Entries kept in a room's backlog. */
export const LOG_CAPACITY = 30;
