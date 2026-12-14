import { z } from 'zod';
import { AIRCRAFT_IDS, type AircraftId } from '@/sim/types';
import { ERROR_CODES, type ErrorCode, EVENT_BACKLOG_MAX, MAX_PLAYERS } from './limits';
import { isRoomCode } from './sanitize';
import { type PlayerState, WireStateSchema } from './state';

/* ------------------------------------------------------------------------------------------ *
 * Message types as the application sees them
 * ------------------------------------------------------------------------------------------ */

export interface ResumeToken {
  /** The seat to take back. */
  playerId: string;
  /** The secret the server issued with that seat. */
  secret: string;
  /** Sequence number of the last chat / goto event the client has seen. */
  lastSeq: number;
}

export interface HelloMessage {
  type: 'hello';
  version: number;
  nick: string;
  aircraft: AircraftId;
  /** Join this room … */
  room?: string;
  /** … or create a new one. Exactly one of `room` and `create` is present. */
  create?: { public: boolean };
  /** Take an existing seat back after a reconnect (requires `room`). */
  resume?: ResumeToken;
}

export type ClientMessage =
  | HelloMessage
  | { type: 'state'; state: PlayerState }
  /** `id` increases with every chat message of this client; the server uses it to drop resends. */
  | { type: 'chat'; id: number; text: string }
  | { type: 'goto'; lat: number; lon: number; label: string }
  | { type: 'setAircraft'; aircraft: AircraftId }
  | { type: 'ping'; clientTime: number }
  | { type: 'leave' };

export interface PlayerInfo {
  id: string;
  nick: string;
  aircraft: AircraftId;
  /** Join order within the room; the lowest remaining number inherits the host role. */
  order: number;
}

export interface RoomSnapshot {
  code: string;
  public: boolean;
  hostId: string;
  players: PlayerInfo[];
}

export interface ChatMessage {
  type: 'chat';
  /** Room-wide sequence number shared by chat and goto events; strictly increasing. */
  seq: number;
  from: string;
  nick: string;
  text: string;
  /** Server clock, ms since the Unix epoch. */
  ts: number;
}

export interface GotoMessage {
  type: 'goto';
  seq: number;
  from: string;
  nick: string;
  lat: number;
  lon: number;
  label: string;
  ts: number;
}

export type RoomEventMessage = ChatMessage | GotoMessage;

export interface WelcomeMessage {
  type: 'welcome';
  version: number;
  /** This client's player id. */
  you: string;
  /** Present it with `you` in a later hello to resume the seat. */
  secret: string;
  /** True when an existing seat was taken back, false for a fresh seat. */
  resumed: boolean;
  serverTime: number;
  room: RoomSnapshot;
  /** Sequence number of the room's latest chat / goto event. */
  lastSeq: number;
  /** Events after the `lastSeq` given in the resume token, oldest first. */
  backlog: RoomEventMessage[];
}

export interface StatesMessage {
  type: 'states';
  states: { id: string; state: PlayerState }[];
}

export type ServerMessage =
  | WelcomeMessage
  | { type: 'playerJoined'; player: PlayerInfo }
  | { type: 'playerLeft'; playerId: string }
  | StatesMessage
  | ChatMessage
  | GotoMessage
  | { type: 'hostChanged'; hostId: string }
  | { type: 'aircraftChanged'; playerId: string; aircraft: AircraftId }
  /** The chat message with this client id was accepted (or had been accepted before). */
  | { type: 'chatAck'; id: number }
  /** This connection will be closed in `closesInMs`; open a new one and resume now. */
  | { type: 'migrate'; closesInMs: number }
  | { type: 'pong'; clientTime: number; serverTime: number }
  | { type: 'error'; code: ErrorCode; message: string };

/* ------------------------------------------------------------------------------------------ *
 * Wire schemas (compact JSON: one-letter keys, arrays for players and states)
 * ------------------------------------------------------------------------------------------ */

export const PLAYER_ID_PATTERN = /^[A-Za-z0-9_-]{8}$/;
export const SECRET_PATTERN = /^[A-Za-z0-9_-]{32}$/;

const aircraftId = z.enum(AIRCRAFT_IDS as readonly [AircraftId, ...AircraftId[]]);
const playerId = z.string().regex(PLAYER_ID_PATTERN);
const roomCode = z.string().refine(isRoomCode, { message: 'not a room code' });
const sequence = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const epochMs = z.number().min(0).max(1e14);
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
/** Raw text fields are bounded here and sanitised (and length-checked in code points) later. */
const rawText = (max: number) => z.string().max(max);

export const ClientWireSchema = z.discriminatedUnion('t', [
  z.strictObject({
    t: z.literal('h'),
    v: z.number().int(),
    n: rawText(256),
    a: aircraftId,
    r: roomCode.optional(),
    c: z.strictObject({ p: z.boolean() }).optional(),
    x: z.strictObject({ id: playerId, k: z.string().regex(SECRET_PATTERN), q: sequence }).optional(),
  }),
  z.strictObject({ t: z.literal('s'), s: WireStateSchema }),
  z.strictObject({ t: z.literal('c'), i: sequence.min(1), m: rawText(1024) }),
  z.strictObject({ t: z.literal('g'), la: latitude, lo: longitude, lb: rawText(512) }),
  z.strictObject({ t: z.literal('a'), a: aircraftId }),
  z.strictObject({ t: z.literal('p'), c: z.number().min(0).max(1e14) }),
  z.strictObject({ t: z.literal('x') }),
]);
export type ClientWire = z.infer<typeof ClientWireSchema>;

/** [id, nick, aircraft, joinOrder] */
const wirePlayer = z.tuple([playerId, z.string().min(1).max(128), aircraftId, sequence]);

const wireChat = z.object({
  t: z.literal('c'),
  q: sequence,
  f: playerId,
  n: z.string(),
  m: z.string(),
  ts: epochMs,
});

const wireGoto = z.object({
  t: z.literal('g'),
  q: sequence,
  f: playerId,
  n: z.string(),
  la: latitude,
  lo: longitude,
  lb: z.string(),
  ts: epochMs,
});

export const ServerWireSchema = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('w'),
    v: z.number().int(),
    id: playerId,
    k: z.string().regex(SECRET_PATTERN),
    rs: z.union([z.literal(0), z.literal(1)]),
    now: epochMs,
    r: z.object({
      c: roomCode,
      p: z.union([z.literal(0), z.literal(1)]),
      h: playerId,
      pl: z.array(wirePlayer).min(1).max(MAX_PLAYERS),
    }),
    q: sequence,
    lg: z.array(z.discriminatedUnion('t', [wireChat, wireGoto])).max(EVENT_BACKLOG_MAX),
  }),
  z.object({ t: z.literal('j'), p: wirePlayer }),
  z.object({ t: z.literal('l'), id: playerId }),
  z.object({
    t: z.literal('S'),
    s: z.array(z.tuple([playerId, WireStateSchema])).max(MAX_PLAYERS),
  }),
  wireChat,
  wireGoto,
  z.object({ t: z.literal('H'), id: playerId }),
  z.object({ t: z.literal('A'), id: playerId, a: aircraftId }),
  z.object({ t: z.literal('k'), i: sequence }),
  z.object({ t: z.literal('m'), ms: z.number().min(0).max(3_600_000) }),
  z.object({ t: z.literal('o'), c: z.number().min(0).max(1e14), s: epochMs }),
  z.object({ t: z.literal('e'), c: z.enum(ERROR_CODES), m: z.string().max(500) }),
]);
export type ServerWire = z.infer<typeof ServerWireSchema>;
