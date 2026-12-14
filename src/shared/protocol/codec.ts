import { type ErrorCode, MAX_CLIENT_MESSAGE_BYTES, MAX_SERVER_MESSAGE_BYTES, PROTOCOL_VERSION } from './limits';
import {
  type ChatMessage,
  type ClientMessage,
  type ClientWire,
  ClientWireSchema,
  type GotoMessage,
  type PlayerInfo,
  type RoomEventMessage,
  type ServerMessage,
  type ServerWire,
  ServerWireSchema,
} from './messages';
import { sanitizeChat, sanitizeLabel, sanitizeNick } from './sanitize';
import { type PlayerState, stateFromWire, stateToWire } from './state';

export type DecodeFailureCode = Extract<ErrorCode, 'bad-message' | 'nick-invalid' | 'version-mismatch'>;

export type DecodeResult<T> = { ok: true; msg: T } | { ok: false; code: DecodeFailureCode; message: string };

function fail(code: DecodeFailureCode, message: string): { ok: false; code: DecodeFailureCode; message: string } {
  return { ok: false, code, message };
}

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder('utf-8', { fatal: true });

/** Byte length of a string in UTF-8, without allocating when the answer is obvious. */
export function utf8ByteLength(text: string): number {
  // Every UTF-16 code unit becomes 1–3 bytes, so short strings need no measuring.
  return text.length * 3 <= MAX_CLIENT_MESSAGE_BYTES ? text.length : encoder.encode(text).length;
}

/** Turns a received frame into bounded text and parses it as JSON. Never throws. */
function parseFrame(raw: unknown, maxBytes: number): { ok: true; value: unknown } | { ok: false; message: string } {
  let text: string;
  if (typeof raw === 'string') {
    if (raw.length > maxBytes || (raw.length * 3 > maxBytes && encoder.encode(raw).length > maxBytes)) {
      return { ok: false, message: `message larger than ${maxBytes} bytes` };
    }
    text = raw;
  } else if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) {
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (bytes.length > maxBytes) {
      return { ok: false, message: `message larger than ${maxBytes} bytes` };
    }
    try {
      text = strictDecoder.decode(bytes);
    } catch {
      return { ok: false, message: 'message is not valid UTF-8' };
    }
  } else {
    return { ok: false, message: 'message is not text' };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, message: 'message is not valid JSON' };
  }
}

function describeIssue(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  const issue = error.issues[0];
  if (!issue) {
    return 'invalid message';
  }
  const path = issue.path.map(String).join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}

/* ------------------------------------------------------------------------------------------ *
 * Client → server
 * ------------------------------------------------------------------------------------------ */

export function clientToWire(msg: ClientMessage): ClientWire {
  switch (msg.type) {
    case 'hello':
      return {
        t: 'h',
        v: msg.version,
        n: msg.nick,
        a: msg.aircraft,
        ...(msg.room !== undefined ? { r: msg.room } : {}),
        ...(msg.create ? { c: { p: msg.create.public } } : {}),
        ...(msg.resume ? { x: { id: msg.resume.playerId, k: msg.resume.secret, q: msg.resume.lastSeq } } : {}),
      };
    case 'state':
      return { t: 's', s: stateToWire(msg.state) };
    case 'chat':
      return { t: 'c', i: msg.id, m: msg.text };
    case 'goto':
      return { t: 'g', la: msg.lat, lo: msg.lon, lb: msg.label };
    case 'setAircraft':
      return { t: 'a', a: msg.aircraft };
    case 'ping':
      return { t: 'p', c: msg.clientTime };
    case 'leave':
      return { t: 'x' };
  }
}

export function encodeClient(msg: ClientMessage): string {
  return JSON.stringify(clientToWire(msg));
}

/**
 * Validates one client frame. Never throws: anything that is not a well-formed, in-range message
 * of this protocol version comes back as a failure with a stable code.
 * Text fields are returned sanitised.
 */
export function decodeClient(raw: unknown): DecodeResult<ClientMessage> {
  const frame = parseFrame(raw, MAX_CLIENT_MESSAGE_BYTES);
  if (!frame.ok) {
    return fail('bad-message', frame.message);
  }
  const value = frame.value;
  // The version is checked before the shape, so that a newer client gets a useful answer.
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const head = value as { t?: unknown; v?: unknown };
    if (head.t === 'h' && typeof head.v === 'number' && head.v !== PROTOCOL_VERSION) {
      return fail('version-mismatch', `server speaks protocol ${PROTOCOL_VERSION}, client sent ${String(head.v)}`);
    }
  }
  const parsed = ClientWireSchema.safeParse(value);
  if (!parsed.success) {
    return fail('bad-message', describeIssue(parsed.error));
  }
  const w = parsed.data;
  switch (w.t) {
    case 'h': {
      const nick = sanitizeNick(w.n);
      if (nick === null) {
        return fail('nick-invalid', 'nickname must be 1–20 visible characters');
      }
      if ((w.r === undefined) === (w.c === undefined)) {
        return fail('bad-message', 'hello needs exactly one of a room code and a create request');
      }
      if (w.x && w.r === undefined) {
        return fail('bad-message', 'resume needs a room code');
      }
      return {
        ok: true,
        msg: {
          type: 'hello',
          version: w.v,
          nick,
          aircraft: w.a,
          ...(w.r !== undefined ? { room: w.r } : {}),
          ...(w.c ? { create: { public: w.c.p } } : {}),
          ...(w.x ? { resume: { playerId: w.x.id, secret: w.x.k, lastSeq: w.x.q } } : {}),
        },
      };
    }
    case 's':
      return { ok: true, msg: { type: 'state', state: stateFromWire(w.s) } };
    case 'c': {
      const text = sanitizeChat(w.m);
      if (text === null) {
        return fail('bad-message', 'chat must be 1–200 visible characters');
      }
      return { ok: true, msg: { type: 'chat', id: w.i, text } };
    }
    case 'g': {
      const label = sanitizeLabel(w.lb);
      if (label === null) {
        return fail('bad-message', 'destination label is too long');
      }
      return { ok: true, msg: { type: 'goto', lat: w.la, lon: w.lo, label } };
    }
    case 'a':
      return { ok: true, msg: { type: 'setAircraft', aircraft: w.a } };
    case 'p':
      return { ok: true, msg: { type: 'ping', clientTime: w.c } };
    case 'x':
      return { ok: true, msg: { type: 'leave' } };
  }
}

/* ------------------------------------------------------------------------------------------ *
 * Server → client
 * ------------------------------------------------------------------------------------------ */

type WirePlayer = [string, string, PlayerInfo['aircraft'], number];

function playerToWire(p: PlayerInfo): WirePlayer {
  return [p.id, p.nick, p.aircraft, p.order];
}

function playerFromWire(w: WirePlayer): PlayerInfo {
  return { id: w[0], nick: w[1], aircraft: w[2], order: w[3] };
}

function eventToWire(e: RoomEventMessage): Extract<ServerWire, { t: 'c' | 'g' }> {
  return e.type === 'chat'
    ? { t: 'c', q: e.seq, f: e.from, n: e.nick, m: e.text, ts: e.ts }
    : { t: 'g', q: e.seq, f: e.from, n: e.nick, la: e.lat, lo: e.lon, lb: e.label, ts: e.ts };
}

function eventFromWire(w: Extract<ServerWire, { t: 'c' | 'g' }>): ChatMessage | GotoMessage {
  return w.t === 'c'
    ? { type: 'chat', seq: w.q, from: w.f, nick: w.n, text: w.m, ts: w.ts }
    : { type: 'goto', seq: w.q, from: w.f, nick: w.n, lat: w.la, lon: w.lo, label: w.lb, ts: w.ts };
}

export function serverToWire(msg: ServerMessage): ServerWire {
  switch (msg.type) {
    case 'welcome':
      return {
        t: 'w',
        v: msg.version,
        id: msg.you,
        k: msg.secret,
        rs: msg.resumed ? 1 : 0,
        now: msg.serverTime,
        r: {
          c: msg.room.code,
          p: msg.room.public ? 1 : 0,
          h: msg.room.hostId,
          pl: msg.room.players.map(playerToWire),
        },
        q: msg.lastSeq,
        lg: msg.backlog.map(eventToWire),
      };
    case 'playerJoined':
      return { t: 'j', p: playerToWire(msg.player) };
    case 'playerLeft':
      return { t: 'l', id: msg.playerId };
    case 'states':
      return { t: 'S', s: msg.states.map((entry) => [entry.id, stateToWire(entry.state)]) };
    case 'chat':
    case 'goto':
      return eventToWire(msg);
    case 'hostChanged':
      return { t: 'H', id: msg.hostId };
    case 'aircraftChanged':
      return { t: 'A', id: msg.playerId, a: msg.aircraft };
    case 'chatAck':
      return { t: 'k', i: msg.id };
    case 'migrate':
      return { t: 'm', ms: msg.closesInMs };
    case 'pong':
      return { t: 'o', c: msg.clientTime, s: msg.serverTime };
    case 'error':
      return { t: 'e', c: msg.code, m: msg.message };
  }
}

export function encodeServer(msg: ServerMessage): string {
  return JSON.stringify(serverToWire(msg));
}

/**
 * One player's entry of a `states` frame, pre-encoded. The server encodes each fresh state once
 * and assembles a frame per recipient with encodeStatesFrame, leaving the recipient's own out.
 */
export function encodeStateEntry(id: string, state: PlayerState): string {
  return JSON.stringify([id, stateToWire(state)]);
}

export function encodeStatesFrame(entries: readonly string[]): string {
  return `{"t":"S","s":[${entries.join(',')}]}`;
}

/** Validates one server frame. Never throws. */
export function decodeServer(raw: unknown): DecodeResult<ServerMessage> {
  const frame = parseFrame(raw, MAX_SERVER_MESSAGE_BYTES);
  if (!frame.ok) {
    return fail('bad-message', frame.message);
  }
  const parsed = ServerWireSchema.safeParse(frame.value);
  if (!parsed.success) {
    return fail('bad-message', describeIssue(parsed.error));
  }
  const w = parsed.data;
  switch (w.t) {
    case 'w':
      return {
        ok: true,
        msg: {
          type: 'welcome',
          version: w.v,
          you: w.id,
          secret: w.k,
          resumed: w.rs === 1,
          serverTime: w.now,
          room: { code: w.r.c, public: w.r.p === 1, hostId: w.r.h, players: w.r.pl.map(playerFromWire) },
          lastSeq: w.q,
          backlog: w.lg.map(eventFromWire),
        },
      };
    case 'j':
      return { ok: true, msg: { type: 'playerJoined', player: playerFromWire(w.p) } };
    case 'l':
      return { ok: true, msg: { type: 'playerLeft', playerId: w.id } };
    case 'S':
      return {
        ok: true,
        msg: { type: 'states', states: w.s.map(([id, state]) => ({ id, state: stateFromWire(state) })) },
      };
    case 'c':
    case 'g':
      return { ok: true, msg: eventFromWire(w) };
    case 'H':
      return { ok: true, msg: { type: 'hostChanged', hostId: w.id } };
    case 'A':
      return { ok: true, msg: { type: 'aircraftChanged', playerId: w.id, aircraft: w.a } };
    case 'k':
      return { ok: true, msg: { type: 'chatAck', id: w.i } };
    case 'm':
      return { ok: true, msg: { type: 'migrate', closesInMs: w.ms } };
    case 'o':
      return { ok: true, msg: { type: 'pong', clientTime: w.c, serverTime: w.s } };
    case 'e':
      return { ok: true, msg: { type: 'error', code: w.c, message: w.m } };
  }
}
