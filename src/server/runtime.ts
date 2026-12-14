import { loadServerConfig, type ServerConfig } from './config';
import { MemoryRoomStore } from './memoryRoomStore';
import { isRedisTcpUrl, RedisRoomStore } from './redisRoomStore';
import { RoomHub } from './roomHub';
import type { RoomStore } from './roomStore';

type Env = Readonly<Record<string, string | undefined>>;

export type StorePlan =
  | { kind: 'redis'; url: string }
  | { kind: 'memory' }
  | { kind: 'unavailable'; code: 'no-redis'; message: string };

export const NO_REDIS_MESSAGE =
  'Multiplayer is not available: this deployment has no Redis database. ' +
  'Connect one (Vercel Marketplace → Upstash for Redis) so that REDIS_URL or KV_URL is set, then redeploy.';

export const BAD_REDIS_URL_MESSAGE =
  'Multiplayer is not available: REDIS_URL / KV_URL must be the TCP endpoint (redis:// or rediss://), not a REST URL.';

/**
 * Decides where room state lives. Redis when REDIS_URL (or KV_URL) is set. Without it: memory
 * on a developer machine, where one process serves everybody — but never on Vercel, where each
 * Function instance would silently run its own private set of rooms.
 */
export function planStore(env: Env = process.env): StorePlan {
  const url = (env.REDIS_URL || env.KV_URL || '').trim();
  if (url) {
    return isRedisTcpUrl(url)
      ? { kind: 'redis', url }
      : { kind: 'unavailable', code: 'no-redis', message: BAD_REDIS_URL_MESSAGE };
  }
  if (env.VERCEL) {
    return { kind: 'unavailable', code: 'no-redis', message: NO_REDIS_MESSAGE };
  }
  return { kind: 'memory' };
}

export type Backend =
  | { ok: true; hub: RoomHub; store: RoomStore; config: ServerConfig; onVercel: boolean }
  | { ok: false; code: 'no-redis'; message: string };

/** Builds the room server of this process from the environment. */
export function createBackend(env: Env = process.env): Backend {
  const plan = planStore(env);
  if (plan.kind === 'unavailable') {
    return { ok: false, code: plan.code, message: plan.message };
  }
  const config = loadServerConfig(env);
  const store = plan.kind === 'redis' ? new RedisRoomStore(plan.url) : new MemoryRoomStore();
  return { ok: true, hub: new RoomHub({ store, config }), store, config, onVercel: Boolean(env.VERCEL) };
}

const GLOBAL_KEY = Symbol.for('open-skies.backend');

/**
 * The backend of this instance, created on first use and kept for the life of the process
 * (on `globalThis`, so that module reloads in development do not create a second one).
 */
export function getBackend(): Backend {
  const holder = globalThis as { [GLOBAL_KEY]?: Backend };
  holder[GLOBAL_KEY] ??= createBackend();
  return holder[GLOBAL_KEY];
}

/**
 * For local development without Redis: the HTTP base URL of the standalone WebSocket server
 * (derived from NEXT_PUBLIC_WS_URL), whose memory holds the rooms. The Next rooms API forwards
 * to it so that both see the same rooms. Null whenever a shared store exists or on Vercel.
 */
export function devServerHttpBase(env: Env = process.env): string | null {
  if (env.VERCEL || planStore(env).kind !== 'memory' || !env.NEXT_PUBLIC_WS_URL) {
    return null;
  }
  try {
    const url = new URL(env.NEXT_PUBLIC_WS_URL);
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
      return null;
    }
    return `${url.protocol === 'wss:' ? 'https:' : 'http:'}//${url.host}`;
  } catch {
    return null;
  }
}
