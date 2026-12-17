import Redis, { type RedisOptions } from 'ioredis';
import { PROTOCOL_VERSION } from '@/shared/protocol';
import type { RoomRecord } from './roomLogic';
import { LOG_CAPACITY, type RoomStore, type RoomWrite } from './roomStore';

/** Every key and channel of the application lives under this prefix. */
export const REDIS_PREFIX = 'os:';

/**
 * Rooms, their backlogs and channels and the public-room list live under the protocol version:
 * during a rolling deploy an instance that speaks another version neither finds these rooms nor
 * relays their messages to its clients, which could not decode them (protocol 1 had no fighter
 * aircraft indices). Rate-limit counters stay shared between versions.
 */
export const ROOM_NAMESPACE = `${REDIS_PREFIX}p${PROTOCOL_VERSION}:`;

const roomKey = (code: string) => `${ROOM_NAMESPACE}room:${code}`;
const logKey = (code: string) => `${ROOM_NAMESPACE}log:${code}`;
const channelName = (code: string) => `${ROOM_NAMESPACE}ch:${code}`;
const PUBLIC_KEY = `${ROOM_NAMESPACE}public`;
const counterKey = (key: string) => `${REDIS_PREFIX}rl:${key}`;

/**
 * Compare-and-swap of a room, with its side effects, in one atomic step.
 *
 * KEYS  1 room hash {v, d}   2 backlog list   3 public sorted set
 * ARGV  1 expected version   2 new record JSON ('' = delete)   3 new version   4 TTL ms
 *       5 channel            6 message ('' = none)             7 room code
 *       8 public change ('add' | 'remove' | '')                9 creation time (sorted-set score)
 *       10 backlog capacity  11… backlog entries to append
 */
const WRITE_SCRIPT = `
local current = redis.call('HGET', KEYS[1], 'v')
if (current and tonumber(current) or 0) ~= tonumber(ARGV[1]) then
  return 0
end
if ARGV[2] == '' then
  redis.call('DEL', KEYS[1], KEYS[2])
  redis.call('ZREM', KEYS[3], ARGV[7])
else
  redis.call('HSET', KEYS[1], 'v', ARGV[3], 'd', ARGV[2])
  redis.call('PEXPIRE', KEYS[1], ARGV[4])
  if ARGV[8] == 'add' then
    redis.call('ZADD', KEYS[3], ARGV[9], ARGV[7])
  elseif ARGV[8] == 'remove' then
    redis.call('ZREM', KEYS[3], ARGV[7])
  end
  if #ARGV > 10 then
    for i = 11, #ARGV do
      redis.call('RPUSH', KEYS[2], ARGV[i])
    end
    redis.call('LTRIM', KEYS[2], -tonumber(ARGV[10]), -1)
  end
  redis.call('PEXPIRE', KEYS[2], ARGV[4])
end
if ARGV[6] ~= '' then
  redis.call('PUBLISH', ARGV[5], ARGV[6])
end
return 1
`;

/** Fixed-window counter that expires on its own. KEYS 1 counter; ARGV 1 window ms. */
const HIT_SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return n
`;

interface ScriptedRedis extends Redis {
  osWrite(...args: (string | number)[]): Promise<number>;
  osHit(key: string, windowMs: number): Promise<number>;
}

/** Accepts only TCP Redis URLs; Upstash's REST URL (https://…) cannot carry pub/sub. */
export function isRedisTcpUrl(url: string): boolean {
  return /^rediss?:\/\/\S+$/i.test(url);
}

const ERROR_LOG_INTERVAL_MS = 10_000;

/**
 * RoomStore on Redis through ioredis (TCP; `rediss://` for Upstash). One command connection and
 * one subscriber connection per instance. Every key carries a TTL that the instances serving a
 * room keep refreshing, so whatever a crashed instance leaves behind expires by itself.
 */
export class RedisRoomStore implements RoomStore {
  readonly kind = 'redis';
  private readonly commands: ScriptedRedis;
  private readonly subscriber: Redis;
  private readonly listeners = new Map<string, Set<(message: string) => void>>();
  private lastErrorLogAt = 0;

  constructor(url: string, options: RedisOptions = {}) {
    if (!isRedisTcpUrl(url)) {
      throw new Error('REDIS_URL must be a redis:// or rediss:// URL (the TCP endpoint, not the REST URL)');
    }
    const base: RedisOptions = {
      connectTimeout: 5_000,
      // Back off quickly at first, then every two seconds, for as long as the instance lives.
      retryStrategy: (attempt) => Math.min(attempt * 200, 2_000),
      ...options,
    };
    // Commands fail fast instead of queueing forever while Redis is unreachable.
    const commands = new Redis(url, { ...base, maxRetriesPerRequest: 2, commandTimeout: 5_000 });
    commands.defineCommand('osWrite', { numberOfKeys: 3, lua: WRITE_SCRIPT });
    commands.defineCommand('osHit', { numberOfKeys: 1, lua: HIT_SCRIPT });
    this.commands = commands as ScriptedRedis;
    // Subscriptions are re-established by ioredis after a reconnect.
    this.subscriber = new Redis(url, { ...base, maxRetriesPerRequest: null, autoResubscribe: true });
    this.commands.on('error', (error) => this.logError('command connection', error));
    this.subscriber.on('error', (error) => this.logError('subscriber connection', error));
    this.subscriber.on('message', (channel: string, message: string) => {
      const set = this.listeners.get(channel);
      if (set) {
        for (const listener of [...set]) {
          listener(message);
        }
      }
    });
  }

  private logError(what: string, error: Error): void {
    const now = Date.now();
    if (now - this.lastErrorLogAt >= ERROR_LOG_INTERVAL_MS) {
      this.lastErrorLogAt = now;
      console.error(`[open-skies] Redis ${what}: ${error.message}`);
    }
  }

  async read(code: string): Promise<RoomRecord | null> {
    const json = await this.commands.hget(roomKey(code), 'd');
    return json ? (JSON.parse(json) as RoomRecord) : null;
  }

  async write(write: RoomWrite): Promise<boolean> {
    const applied = await this.commands.osWrite(
      roomKey(write.code),
      logKey(write.code),
      PUBLIC_KEY,
      write.expectedVersion,
      write.next ? JSON.stringify(write.next) : '',
      write.next ? write.next.v : 0,
      Math.max(1, Math.round(write.ttlMs)),
      channelName(write.code),
      write.publish ?? '',
      write.code,
      write.publicChange ?? '',
      write.next ? write.next.created : 0,
      LOG_CAPACITY,
      ...write.log,
    );
    return applied === 1;
  }

  async readLog(code: string): Promise<string[]> {
    return this.commands.lrange(logKey(code), 0, -1);
  }

  async publish(code: string, message: string): Promise<void> {
    await this.commands.publish(channelName(code), message);
  }

  async subscribe(code: string, listener: (message: string) => void): Promise<() => Promise<void>> {
    const channel = channelName(code);
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(listener);
    try {
      await this.subscriber.subscribe(channel);
    } catch (error) {
      this.dropListener(channel, listener);
      throw error;
    }
    return async () => {
      if (this.dropListener(channel, listener)) {
        await this.subscriber.unsubscribe(channel);
      }
    };
  }

  /** Returns true when the channel has no listener left. */
  private dropListener(channel: string, listener: (message: string) => void): boolean {
    const set = this.listeners.get(channel);
    if (!set) {
      return false;
    }
    set.delete(listener);
    if (set.size > 0) {
      return false;
    }
    this.listeners.delete(channel);
    return true;
  }

  async listPublic(limit: number): Promise<RoomRecord[]> {
    // Rooms that expired are still in the sorted set until someone looks: fetch a few extra.
    const codes = await this.commands.zrevrange(PUBLIC_KEY, 0, limit * 2 - 1);
    if (codes.length === 0) {
      return [];
    }
    const pipeline = this.commands.pipeline();
    for (const code of codes) {
      pipeline.hget(roomKey(code), 'd');
    }
    const replies = await pipeline.exec();
    const rooms: RoomRecord[] = [];
    const stale: string[] = [];
    codes.forEach((code, index) => {
      const reply = replies?.[index];
      if (!reply || reply[0]) {
        // Could not be read just now: neither listed nor treated as gone.
        return;
      }
      if (typeof reply[1] === 'string') {
        rooms.push(JSON.parse(reply[1]) as RoomRecord);
      } else {
        stale.push(code);
      }
    });
    if (stale.length > 0) {
      await this.commands.zrem(PUBLIC_KEY, ...stale);
    }
    return rooms.slice(0, limit);
  }

  async hit(key: string, windowMs: number): Promise<number> {
    return this.commands.osHit(counterKey(key), Math.max(1, Math.round(windowMs)));
  }

  async close(): Promise<void> {
    this.listeners.clear();
    this.commands.disconnect();
    this.subscriber.disconnect();
  }
}
