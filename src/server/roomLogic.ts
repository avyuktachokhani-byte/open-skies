import type { AircraftId } from '@/sim/types';
import { MAX_PLAYERS, type PlayerInfo, type RoomEventMessage, type RoomSnapshot } from '@/shared/protocol';

/**
 * The rules of a room, as pure functions over a plain record. Both stores run exactly this code:
 * the store only provides an atomic compare-and-swap of the record (see roomStore.ts).
 *
 * Functions mutate the record they are given (the caller passes a private copy) and append the
 * resulting events; nothing here reads a clock or generates randomness.
 */

export interface SeatRecord {
  /** Nickname. */
  n: string;
  /** Aircraft type. */
  a: AircraftId;
  /** Join order within the room. */
  j: number;
  /** Hash of the seat secret. */
  h: string;
  /** Instance that holds (or last held) the player's socket. */
  i: string;
  /** Connection that holds (or last held) the seat. */
  cn: string;
  /** 1 while a socket is attached, 0 during the resume grace period. */
  c: 0 | 1;
  /** When the seat expires unless refreshed (lease while connected, grace while not), ms epoch. */
  x: number;
  /** Highest chat id accepted from this seat. */
  cs: number;
}

export interface RoomRecord {
  /** Version; every stored change increments it. */
  v: number;
  code: string;
  pub: boolean;
  /** Creation time, ms epoch. */
  created: number;
  /** Host's player id; null until the first player sits down. */
  host: string | null;
  /** Sequence number of the latest chat / goto event. */
  seq: number;
  /** Join counter; the next seat gets jc + 1. */
  jc: number;
  seats: Record<string, SeatRecord>;
}

/** What happened to a room, as told to every instance that serves it. */
export type RoomEvent =
  | { e: 'join'; p: PlayerInfo }
  | { e: 'leave'; id: string }
  | { e: 'host'; id: string }
  | { e: 'ac'; id: string; a: AircraftId }
  | { e: 'chat'; q: number; f: string; n: string; m: string; ts: number }
  | { e: 'goto'; q: number; f: string; n: string; la: number; lo: number; lb: string; ts: number }
  /** A seat moved to connection `cn`; any other connection of that player is obsolete. */
  | { e: 'resume'; id: string; cn: string }
  /** The room was deleted. */
  | { e: 'closed' };

export function newRoom(code: string, isPublic: boolean, now: number): RoomRecord {
  return { v: 0, code, pub: isPublic, created: now, host: null, seq: 0, jc: 0, seats: {} };
}

export function seatCount(room: RoomRecord): number {
  return Object.keys(room.seats).length;
}

/** Seats that count as players right now (not expired), for the public room list. */
export function liveSeatCount(room: RoomRecord, now: number): number {
  let count = 0;
  for (const seat of Object.values(room.seats)) {
    if (seat.x > now) {
      count += 1;
    }
  }
  return count;
}

export function playerInfo(id: string, seat: SeatRecord): PlayerInfo {
  return { id, nick: seat.n, aircraft: seat.a, order: seat.j };
}

/** The room as a joining client sees it. Requires at least one seat. */
export function snapshot(room: RoomRecord): RoomSnapshot {
  const players = Object.entries(room.seats)
    .map(([id, seat]) => playerInfo(id, seat))
    .sort((a, b) => a.order - b.order);
  return { code: room.code, public: room.pub, hostId: room.host ?? players[0].id, players };
}

/** Instances that currently hold a socket of this room, sorted. */
export function instancesOf(room: RoomRecord): string[] {
  const set = new Set<string>();
  for (const seat of Object.values(room.seats)) {
    if (seat.c === 1) {
      set.add(seat.i);
    }
  }
  return [...set].sort();
}

/** When the next seat in its grace period runs out, or null when none is waiting. */
export function nextGraceExpiry(room: RoomRecord): number | null {
  let next: number | null = null;
  for (const seat of Object.values(room.seats)) {
    if (seat.c === 0 && (next === null || seat.x < next)) {
      next = seat.x;
    }
  }
  return next;
}

/** The longest-seated connected player, else the longest-seated player, else nobody. */
function pickHost(room: RoomRecord): string | null {
  let best: string | null = null;
  let bestKey = Infinity;
  for (const [id, seat] of Object.entries(room.seats)) {
    // Connected players sort before players in their grace period.
    const key = seat.j + (seat.c === 1 ? 0 : 1e12);
    if (key < bestKey) {
      best = id;
      bestKey = key;
    }
  }
  return best;
}

function removeSeat(room: RoomRecord, id: string, events: RoomEvent[]): void {
  delete room.seats[id];
  events.push({ e: 'leave', id });
  if (room.host === id) {
    room.host = pickHost(room);
    if (room.host !== null) {
      events.push({ e: 'host', id: room.host });
    }
  }
}

/** Removes every seat whose lease or grace period has run out. Returns whether any was removed. */
export function reapExpired(room: RoomRecord, now: number, events: RoomEvent[]): boolean {
  const expired = Object.entries(room.seats)
    .filter(([, seat]) => seat.x <= now)
    .sort((a, b) => a[1].j - b[1].j)
    .map(([id]) => id);
  for (const id of expired) {
    removeSeat(room, id, events);
  }
  return expired.length > 0;
}

/** True when the room has had players and the last one is gone: it must be deleted. */
export function isAbandoned(room: RoomRecord): boolean {
  return room.jc > 0 && seatCount(room) === 0;
}

export interface SeatRequest {
  playerId: string;
  secretHash: string;
  nick: string;
  aircraft: AircraftId;
  instanceId: string;
  connId: string;
  now: number;
  leaseMs: number;
}

/** Seats a new player. Expired seats are cleared first so they never block the cap. */
export function joinSeat(room: RoomRecord, req: SeatRequest, events: RoomEvent[]): 'ok' | 'room-full' | 'id-taken' {
  reapExpired(room, req.now, events);
  if (room.seats[req.playerId]) {
    return 'id-taken';
  }
  if (seatCount(room) >= MAX_PLAYERS) {
    return 'room-full';
  }
  room.jc += 1;
  const seat: SeatRecord = {
    n: req.nick,
    a: req.aircraft,
    j: room.jc,
    h: req.secretHash,
    i: req.instanceId,
    cn: req.connId,
    c: 1,
    x: req.now + req.leaseMs,
    cs: 0,
  };
  room.seats[req.playerId] = seat;
  events.push({ e: 'join', p: playerInfo(req.playerId, seat) });
  if (room.host === null) {
    room.host = req.playerId;
    events.push({ e: 'host', id: req.playerId });
  }
  return 'ok';
}

export interface ResumeRequest {
  playerId: string;
  /** Decides whether the presented secret matches the stored hash. */
  secretOk: (storedHash: string) => boolean;
  instanceId: string;
  connId: string;
  now: number;
  leaseMs: number;
}

/**
 * Hands an existing seat to a new connection, from any instance, without telling the players:
 * only the instances learn about it (to drop the connection that held the seat before).
 */
export function resumeSeat(room: RoomRecord, req: ResumeRequest, events: RoomEvent[]): boolean {
  reapExpired(room, req.now, events);
  const seat = room.seats[req.playerId];
  if (!seat || !req.secretOk(seat.h)) {
    return false;
  }
  seat.i = req.instanceId;
  seat.cn = req.connId;
  seat.c = 1;
  seat.x = req.now + req.leaseMs;
  events.push({ e: 'resume', id: req.playerId, cn: req.connId });
  return true;
}

/** The socket of a seat closed: start the grace period. No-op unless `connId` still holds the seat. */
export function disconnectSeat(room: RoomRecord, playerId: string, connId: string, now: number, graceMs: number): boolean {
  const seat = room.seats[playerId];
  if (!seat || seat.cn !== connId || seat.c === 0) {
    return false;
  }
  seat.c = 0;
  seat.x = now + graceMs;
  return true;
}

/** The player left on purpose: free the seat at once. No-op unless `connId` still holds the seat. */
export function leaveSeat(room: RoomRecord, playerId: string, connId: string, events: RoomEvent[]): boolean {
  const seat = room.seats[playerId];
  if (!seat || seat.cn !== connId) {
    return false;
  }
  removeSeat(room, playerId, events);
  return true;
}

/**
 * An instance's periodic refresh: renews the leases of the seats whose connection it still
 * holds, frees seats it is recorded as holding but does not (a close it failed to record), and
 * clears expired seats of any instance.
 */
export function heartbeatSeats(
  room: RoomRecord,
  instanceId: string,
  liveConnIds: Pick<ReadonlySet<string>, 'has'>,
  now: number,
  leaseMs: number,
  events: RoomEvent[],
): void {
  for (const [id, seat] of Object.entries(room.seats).sort((a, b) => a[1].j - b[1].j)) {
    if (seat.i !== instanceId || seat.c !== 1) {
      continue;
    }
    if (liveConnIds.has(seat.cn)) {
      seat.x = now + leaseMs;
    } else {
      removeSeat(room, id, events);
    }
  }
  reapExpired(room, now, events);
}

export type MemberVerdict = 'ok' | 'not-member';

/** True when `connId` is the connection currently holding the seat. */
function holdsSeat(room: RoomRecord, playerId: string, connId: string): boolean {
  const seat = room.seats[playerId];
  return seat !== undefined && seat.cn === connId && seat.c === 1;
}

export function chat(
  room: RoomRecord,
  playerId: string,
  connId: string,
  chatId: number,
  text: string,
  now: number,
  events: RoomEvent[],
): MemberVerdict | 'duplicate' {
  if (!holdsSeat(room, playerId, connId)) {
    return 'not-member';
  }
  const seat = room.seats[playerId];
  if (chatId <= seat.cs) {
    return 'duplicate';
  }
  seat.cs = chatId;
  room.seq += 1;
  events.push({ e: 'chat', q: room.seq, f: playerId, n: seat.n, m: text, ts: now });
  return 'ok';
}

export function gotoAll(
  room: RoomRecord,
  playerId: string,
  connId: string,
  target: { lat: number; lon: number; label: string },
  now: number,
  events: RoomEvent[],
): MemberVerdict | 'not-host' {
  if (!holdsSeat(room, playerId, connId)) {
    return 'not-member';
  }
  if (room.host !== playerId) {
    return 'not-host';
  }
  room.seq += 1;
  events.push({
    e: 'goto',
    q: room.seq,
    f: playerId,
    n: room.seats[playerId].n,
    la: target.lat,
    lo: target.lon,
    lb: target.label,
    ts: now,
  });
  return 'ok';
}

export function setAircraft(
  room: RoomRecord,
  playerId: string,
  connId: string,
  aircraft: AircraftId,
  events: RoomEvent[],
): MemberVerdict {
  if (!holdsSeat(room, playerId, connId)) {
    return 'not-member';
  }
  const seat = room.seats[playerId];
  if (seat.a !== aircraft) {
    seat.a = aircraft;
    events.push({ e: 'ac', id: playerId, a: aircraft });
  }
  return 'ok';
}

/** A logged event as the message a client receives. */
export function eventMessage(event: Extract<RoomEvent, { e: 'chat' | 'goto' }>): RoomEventMessage {
  return event.e === 'chat'
    ? { type: 'chat', seq: event.q, from: event.f, nick: event.n, text: event.m, ts: event.ts }
    : { type: 'goto', seq: event.q, from: event.f, nick: event.n, lat: event.la, lon: event.lo, label: event.lb, ts: event.ts };
}
