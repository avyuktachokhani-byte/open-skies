import { STATE_HZ } from '@/shared/protocol';

/** Tunables of the room server. Defaults suit production; tests shorten the timers through env. */
export interface ServerConfig {
  /** How often fresh states are relayed to the members of a room on this instance. */
  stateHz: number;
  /** How often this instance publishes its members' states to other instances through Redis. */
  redisStateHz: number;
  /** A connection is closed normally this long after it was accepted (the platform limit is 300 s). */
  maxLifetimeMs: number;
  /** `migrate` is sent this long before the connection is closed. */
  migrateLeadMs: number;
  /** A seat whose socket closed is kept this long for a resume before the player is announced gone. */
  graceMs: number;
  /** A connected seat expires this long after its instance last refreshed it (instance crash). */
  leaseMs: number;
  /** How often an instance refreshes the seats and rooms it serves. */
  heartbeatMs: number;
  /** Rooms expire this long after the last refresh, whatever happened to their instances. */
  roomTtlMs: number;
  /** A created room nobody has joined yet is kept this long. */
  emptyRoomTtlMs: number;
  /** A connection that sends nothing for this long is closed. */
  idleTimeoutMs: number;
  /** A connection must say hello within this time. */
  helloTimeoutMs: number;
  /** Per client IP, per minute. */
  ipConnectionsPerMinute: number;
  ipRoomCreatesPerMinute: number;
  ipApiRequestsPerMinute: number;
}

export const DEFAULT_SERVER_CONFIG: ServerConfig = {
  stateHz: STATE_HZ,
  redisStateHz: 10,
  maxLifetimeMs: 295_000,
  migrateLeadMs: 30_000,
  graceMs: 15_000,
  leaseMs: 40_000,
  heartbeatMs: 15_000,
  roomTtlMs: 90_000,
  emptyRoomTtlMs: 60_000,
  idleTimeoutMs: 30_000,
  helloTimeoutMs: 10_000,
  ipConnectionsPerMinute: 60,
  ipRoomCreatesPerMinute: 10,
  ipApiRequestsPerMinute: 120,
};

type Env = Readonly<Record<string, string | undefined>>;

function numberFromEnv(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    console.warn(`[open-skies] ignoring ${name}=${raw}: expected a number between ${min} and ${max}`);
    return fallback;
  }
  return value;
}

/**
 * Reads the optional tuning variables:
 *   OPEN_SKIES_STATE_HZ               relay rate within an instance (1–15, default 15)
 *   OPEN_SKIES_REDIS_STATE_HZ         cross-instance state rate through Redis (1–15, default 10)
 *   OPEN_SKIES_WS_MAX_LIFETIME_MS     connection lifetime (default 295 000)
 *   OPEN_SKIES_WS_MIGRATE_LEAD_MS     advance notice before the lifetime ends (default 30 000)
 *   OPEN_SKIES_SEAT_GRACE_MS          resume window after a socket closes (default 15 000)
 *   OPEN_SKIES_SEAT_LEASE_MS          seat expiry after an instance stops refreshing (default 40 000)
 *   OPEN_SKIES_HEARTBEAT_MS           refresh interval (default 15 000)
 *   OPEN_SKIES_ROOM_TTL_MS            room expiry backstop (default 90 000)
 *   OPEN_SKIES_IP_CONNECTIONS_PER_MIN connection attempts per client IP per minute (default 60)
 *   OPEN_SKIES_IP_ROOMS_PER_MIN       rooms created per client IP per minute (default 10)
 */
export function loadServerConfig(env: Env = process.env): ServerConfig {
  const d = DEFAULT_SERVER_CONFIG;
  const heartbeatMs = numberFromEnv(env, 'OPEN_SKIES_HEARTBEAT_MS', d.heartbeatMs, 100, 60_000);
  // A lease must outlive two missed heartbeats and a room must outlive its leases, whatever is configured.
  const leaseMs = Math.max(
    numberFromEnv(env, 'OPEN_SKIES_SEAT_LEASE_MS', d.leaseMs, 200, 600_000),
    heartbeatMs * 2,
  );
  const roomTtlMs = Math.max(numberFromEnv(env, 'OPEN_SKIES_ROOM_TTL_MS', d.roomTtlMs, 500, 3_600_000), leaseMs + heartbeatMs);
  const maxLifetimeMs = numberFromEnv(env, 'OPEN_SKIES_WS_MAX_LIFETIME_MS', d.maxLifetimeMs, 1000, 3_600_000);
  return {
    stateHz: numberFromEnv(env, 'OPEN_SKIES_STATE_HZ', d.stateHz, 1, STATE_HZ),
    redisStateHz: numberFromEnv(env, 'OPEN_SKIES_REDIS_STATE_HZ', d.redisStateHz, 1, STATE_HZ),
    maxLifetimeMs,
    migrateLeadMs: numberFromEnv(env, 'OPEN_SKIES_WS_MIGRATE_LEAD_MS', d.migrateLeadMs, 0, 600_000),
    graceMs: numberFromEnv(env, 'OPEN_SKIES_SEAT_GRACE_MS', d.graceMs, 100, 600_000),
    leaseMs,
    heartbeatMs,
    roomTtlMs,
    emptyRoomTtlMs: Math.min(d.emptyRoomTtlMs, roomTtlMs),
    idleTimeoutMs: d.idleTimeoutMs,
    helloTimeoutMs: d.helloTimeoutMs,
    ipConnectionsPerMinute: numberFromEnv(env, 'OPEN_SKIES_IP_CONNECTIONS_PER_MIN', d.ipConnectionsPerMinute, 1, 1e6),
    ipRoomCreatesPerMinute: numberFromEnv(env, 'OPEN_SKIES_IP_ROOMS_PER_MIN', d.ipRoomCreatesPerMinute, 1, 1e6),
    ipApiRequestsPerMinute: d.ipApiRequestsPerMinute,
  };
}
