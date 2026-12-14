import type { AircraftId } from '@/sim/types';
import {
  EVENT_BACKLOG_MAX,
  type ErrorCode,
  MAX_PLAYERS,
  type PublicRoom,
  type RoomEventMessage,
  type RoomSnapshot,
} from '@/shared/protocol';
import type { ServerConfig } from './config';
import { hashSecret, randomPlayerId, randomRoomCode, randomSecret, secretMatches } from './ids';
import {
  chat,
  disconnectSeat,
  eventMessage,
  gotoAll,
  heartbeatSeats,
  instancesOf,
  isAbandoned,
  joinSeat,
  leaveSeat,
  liveSeatCount,
  newRoom,
  nextGraceExpiry,
  reapExpired,
  resumeSeat,
  type RoomEvent,
  type RoomRecord,
  seatCount,
  setAircraft,
  snapshot,
} from './roomLogic';
import type { RoomStore } from './roomStore';

/** What instances tell each other on a room's channel. */
export type ChannelMessage =
  | {
      k: 'ev';
      /** Room version after the change. */
      v: number;
      /** Instances holding a socket of the room after the change. */
      inst: string[];
      /** When the next seat in its grace period expires. */
      next: number | null;
      ev: RoomEvent[];
    }
  | {
      k: 'st';
      /** Publishing instance. */
      i: string;
      /** [playerId, wire state] pairs. */
      s: unknown[];
    };

export type RoomEnvelope = Extract<ChannelMessage, { k: 'ev' }>;

export interface SeatGrant {
  ok: true;
  playerId: string;
  secret: string;
  resumed: boolean;
  room: RoomSnapshot;
  /** Room version of the snapshot: events with a higher version are news to this player. */
  version: number;
  lastSeq: number;
  backlog: RoomEventMessage[];
  instances: string[];
  nextExpiry: number | null;
}

export interface SeatRefusal {
  ok: false;
  code: Extract<ErrorCode, 'room-full' | 'room-not-found'>;
}

export interface RoomPulse {
  /** False when the room no longer exists. */
  exists: boolean;
  instances: string[];
  nextExpiry: number | null;
}

/** A compare-and-swap kept losing against other writers; the caller may retry later. */
export class RoomConflictError extends Error {
  constructor(code: string) {
    super(`room ${code} is too busy to update`);
    this.name = 'RoomConflictError';
  }
}

interface Step<R> {
  result: R;
  /** True when `room` was changed and must be stored. */
  changed: boolean;
}

const MAX_ATTEMPTS = 24;
const PUBLIC_LIST_LIMIT = 50;
const PUBLIC_LIST_CACHE_MS = 2_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Room operations for one instance: the rules of roomLogic.ts applied through optimistic
 * transactions on a RoomStore (read, compute, compare-and-swap, retry on conflict).
 */
export class Rooms {
  private publicCache: { at: number; rooms: PublicRoom[] } | null = null;

  constructor(
    readonly store: RoomStore,
    readonly instanceId: string,
    private readonly config: ServerConfig,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Reads the room, lets `fn` change a private copy and stores the result atomically together
   * with the events it produced. Retries when another writer got in between.
   */
  private async transact<R>(
    code: string,
    fn: (room: RoomRecord | null, events: RoomEvent[], now: number) => Step<R> | { create: RoomRecord; result: R },
  ): Promise<{ result: R; room: RoomRecord | null }> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const before = await this.store.read(code);
      const now = this.now();
      const events: RoomEvent[] = [];
      const draft = before ? (JSON.parse(JSON.stringify(before)) as RoomRecord) : null;
      const step = fn(draft, events, now);

      let after: RoomRecord | null;
      if ('create' in step) {
        after = step.create;
      } else if (!step.changed || draft === null) {
        return { result: step.result, room: before };
      } else {
        after = draft;
      }

      const deleted = isAbandoned(after);
      if (deleted) {
        events.push({ e: 'closed' });
      }
      const next = deleted ? null : { ...after, v: (before?.v ?? 0) + 1 };

      // Instances only need to hear about a change that concerns players or routing.
      const instances = next ? instancesOf(next) : [];
      const nextExpiry = next ? nextGraceExpiry(next) : null;
      const routingChanged =
        before !== null &&
        (instancesOf(before).join() !== instances.join() || nextGraceExpiry(before) !== nextExpiry);
      const envelope: RoomEnvelope | null =
        events.length > 0 || routingChanged
          ? { k: 'ev', v: next ? next.v : (before?.v ?? 0) + 1, inst: instances, next: nextExpiry, ev: events }
          : null;

      const applied = await this.store.write({
        code,
        expectedVersion: before?.v ?? 0,
        next,
        ttlMs: next && seatCount(next) === 0 ? this.config.emptyRoomTtlMs : this.config.roomTtlMs,
        publish: envelope ? JSON.stringify(envelope) : null,
        log: events.filter((e) => e.e === 'chat' || e.e === 'goto').map((e) => JSON.stringify(e)),
        publicChange: next && before === null && next.pub ? 'add' : null,
      });
      if (applied) {
        if ('create' in step || step.changed) {
          this.publicCache = null;
        }
        return { result: step.result, room: next };
      }
      await sleep(Math.random() * Math.min(40, 4 * (attempt + 1)));
    }
    throw new RoomConflictError(code);
  }

  /** Reserves a new, unique room code. The room exists but stays empty until someone joins. */
  async createRoom(isPublic: boolean): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = randomRoomCode();
      const { result } = await this.transact<boolean>(code, (room, _events, now) =>
        room === null ? { create: newRoom(code, isPublic, now), result: true } : { result: false, changed: false },
      );
      if (result) {
        return code;
      }
    }
    throw new Error('could not find a free room code');
  }

  private grant(
    room: RoomRecord,
    playerId: string,
    secret: string,
    resumed: boolean,
    backlog: RoomEventMessage[],
  ): SeatGrant {
    return {
      ok: true,
      playerId,
      secret,
      resumed,
      room: snapshot(room),
      version: room.v,
      lastSeq: room.seq,
      backlog,
      instances: instancesOf(room),
      nextExpiry: nextGraceExpiry(room),
    };
  }

  /** Seats a new player and issues their id and secret. */
  async join(code: string, who: { nick: string; aircraft: AircraftId; connId: string }): Promise<SeatGrant | SeatRefusal> {
    const secret = randomSecret();
    const secretHash = hashSecret(secret);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const playerId = randomPlayerId();
      const { result, room } = await this.transact<'ok' | 'room-full' | 'room-not-found' | 'id-taken'>(
        code,
        (draft, events, now) => {
          if (draft === null) {
            return { result: 'room-not-found', changed: false };
          }
          const verdict = joinSeat(
            draft,
            {
              playerId,
              secretHash,
              nick: who.nick,
              aircraft: who.aircraft,
              instanceId: this.instanceId,
              connId: who.connId,
              now,
              leaseMs: this.config.leaseMs,
            },
            events,
          );
          // A refusal stores nothing, not even the expired seats cleared on the way.
          return { result: verdict, changed: verdict === 'ok' };
        },
      );
      if (result === 'ok' && room) {
        return this.grant(room, playerId, secret, false, []);
      }
      if (result !== 'id-taken') {
        return { ok: false, code: result === 'room-full' ? 'room-full' : 'room-not-found' };
      }
    }
    throw new Error('could not allocate a player id');
  }

  /**
   * Takes a seat back with its id and secret, from whichever instance the player reconnected to.
   * When the seat is gone (grace period over) but the room still exists, the player is seated
   * anew instead.
   */
  async resume(
    code: string,
    who: { playerId: string; secret: string; lastSeq: number; nick: string; aircraft: AircraftId; connId: string },
  ): Promise<SeatGrant | SeatRefusal> {
    const { result, room } = await this.transact<boolean>(code, (draft, events, now) => {
      if (draft === null) {
        return { result: false, changed: false };
      }
      const resumed = resumeSeat(
        draft,
        {
          playerId: who.playerId,
          secretOk: (stored) => secretMatches(who.secret, stored),
          instanceId: this.instanceId,
          connId: who.connId,
          now,
          leaseMs: this.config.leaseMs,
        },
        events,
      );
      return { result: resumed, changed: resumed };
    });
    if (!result || !room) {
      return this.join(code, who);
    }
    let backlog: RoomEventMessage[] = [];
    if (room.seq > who.lastSeq) {
      backlog = (await this.store.readLog(code))
        .map((json) => JSON.parse(json) as Extract<RoomEvent, { e: 'chat' | 'goto' }>)
        .filter((event) => event.q > who.lastSeq)
        .slice(-EVENT_BACKLOG_MAX)
        .map(eventMessage);
    }
    return this.grant(room, who.playerId, who.secret, true, backlog);
  }

  private pulse(room: RoomRecord | null): RoomPulse {
    return room
      ? { exists: true, instances: instancesOf(room), nextExpiry: nextGraceExpiry(room) }
      : { exists: false, instances: [], nextExpiry: null };
  }

  /** The socket holding a seat closed: keep the seat for the grace period. */
  async disconnect(code: string, playerId: string, connId: string): Promise<RoomPulse> {
    const { room } = await this.transact<null>(code, (draft, _events, now) => ({
      result: null,
      changed: draft !== null && disconnectSeat(draft, playerId, connId, now, this.config.graceMs),
    }));
    return this.pulse(room);
  }

  /** The player left on purpose: free the seat now. */
  async leave(code: string, playerId: string, connId: string): Promise<RoomPulse> {
    const { room } = await this.transact<null>(code, (draft, events) => ({
      result: null,
      changed: draft !== null && leaveSeat(draft, playerId, connId, events),
    }));
    return this.pulse(room);
  }

  /** Clears seats whose grace period or lease ran out. Safe to call from any instance, any time. */
  async reap(code: string): Promise<RoomPulse> {
    const { room } = await this.transact<null>(code, (draft, events, now) => ({
      result: null,
      changed: draft !== null && reapExpired(draft, now, events),
    }));
    return this.pulse(room);
  }

  /** Renews this instance's seats in a room (and the room's expiry), and clears expired seats. */
  async heartbeat(code: string, liveConnIds: Pick<ReadonlySet<string>, 'has'>): Promise<RoomPulse> {
    const { room } = await this.transact<null>(code, (draft, events, now) => {
      if (draft === null) {
        return { result: null, changed: false };
      }
      heartbeatSeats(draft, this.instanceId, liveConnIds, now, this.config.leaseMs, events);
      return { result: null, changed: true };
    });
    return this.pulse(room);
  }

  async chat(code: string, playerId: string, connId: string, chatId: number, text: string): Promise<'ok' | 'duplicate' | 'not-member'> {
    const { result } = await this.transact<'ok' | 'duplicate' | 'not-member'>(code, (draft, events, now) => {
      if (draft === null) {
        return { result: 'not-member', changed: false };
      }
      const verdict = chat(draft, playerId, connId, chatId, text, now, events);
      return { result: verdict, changed: verdict === 'ok' };
    });
    return result;
  }

  async goto(
    code: string,
    playerId: string,
    connId: string,
    target: { lat: number; lon: number; label: string },
  ): Promise<'ok' | 'not-host' | 'not-member'> {
    const { result } = await this.transact<'ok' | 'not-host' | 'not-member'>(code, (draft, events, now) => {
      if (draft === null) {
        return { result: 'not-member', changed: false };
      }
      const verdict = gotoAll(draft, playerId, connId, target, now, events);
      return { result: verdict, changed: verdict === 'ok' };
    });
    return result;
  }

  async setAircraft(code: string, playerId: string, connId: string, aircraft: AircraftId): Promise<void> {
    await this.transact<null>(code, (draft, events) => {
      if (draft === null) {
        return { result: null, changed: false };
      }
      setAircraft(draft, playerId, connId, aircraft, events);
      return { result: null, changed: events.length > 0 };
    });
  }

  /** Listens to a room's channel. Malformed messages are dropped. */
  async subscribe(code: string, listener: (message: ChannelMessage) => void): Promise<() => Promise<void>> {
    return this.store.subscribe(code, (raw) => {
      let message: ChannelMessage;
      try {
        message = JSON.parse(raw) as ChannelMessage;
      } catch {
        return;
      }
      if (message && (message.k === 'ev' || message.k === 'st')) {
        listener(message);
      }
    });
  }

  /** Sends this instance's fresh states (pre-encoded [playerId, wire state] entries) to the others. */
  async publishStates(code: string, entries: readonly string[]): Promise<void> {
    await this.store.publish(code, `{"k":"st","i":${JSON.stringify(this.instanceId)},"s":[${entries.join(',')}]}`);
  }

  /** Public rooms with at least one player, newest first. Cached briefly per instance. */
  async listPublic(): Promise<PublicRoom[]> {
    const now = this.now();
    if (this.publicCache && now - this.publicCache.at < PUBLIC_LIST_CACHE_MS) {
      return this.publicCache.rooms;
    }
    const records = await this.store.listPublic(PUBLIC_LIST_LIMIT);
    const rooms = records
      .map((room) => ({
        code: room.code,
        players: liveSeatCount(room, now),
        maxPlayers: MAX_PLAYERS,
        createdAt: room.created,
      }))
      .filter((room) => room.players > 0);
    this.publicCache = { at: now, rooms };
    return rooms;
  }

  /** Counts an attempt by `ip` and tells whether it is within `limit` per minute. */
  async allow(kind: 'conn' | 'create' | 'api', ip: string, limit: number): Promise<boolean> {
    return (await this.store.hit(`${kind}:${ip}`, 60_000)) <= limit;
  }
}
