import {
  CloseCode,
  type CloseCodeValue,
  type ClientMessage,
  decodeClient,
  encodeServer,
  encodeStateEntry,
  encodeStatesFrame,
  type ErrorCode,
  type HelloMessage,
  PLAYER_ID_PATTERN,
  PROTOCOL_VERSION,
  type ServerMessage,
} from '@/shared/protocol';
import { DEFAULT_SERVER_CONFIG, type ServerConfig } from './config';
import { randomConnectionId, randomInstanceId } from './ids';
import { ConnectionLimiter, type MessageClass } from './rateLimit';
import { eventMessage, type RoomEvent } from './roomLogic';
import { type ChannelMessage, type RoomEnvelope, type RoomPulse, Rooms, type SeatGrant } from './rooms';
import type { RoomStore } from './roomStore';

/**
 * The part of a WebSocket the hub needs. `ws` sockets (from `upgradeWebSocket` on Vercel and from
 * the standalone development server) satisfy it as they are.
 */
export interface HubSocket {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  terminate?(): void;
  on(event: 'message', listener: (data: unknown, isBinary: boolean) => void): unknown;
  on(event: 'close', listener: (code: number) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export interface ConnectionMeta {
  /** Client address, used for per-IP limits. */
  ip: string;
  /** When the platform accepted the connection (defaults to now); the lifetime counts from here. */
  acceptedAt?: number;
  /**
   * When the platform will cut the connection, ms epoch, if it says (Vercel: getDeadline()).
   * The connection is then closed DEADLINE_MARGIN_MS before it, or at the configured lifetime if
   * that comes first.
   */
  deadlineAt?: number;
}

export interface RoomHubOptions {
  store: RoomStore;
  config?: ServerConfig;
  instanceId?: string;
  now?: () => number;
}

type Phase = 'new' | 'joining' | 'joined' | 'closed';

interface Conn {
  readonly id: string;
  readonly socket: HubSocket;
  readonly ip: string;
  readonly acceptedAt: number;
  /** When this server closes the connection (normal close; `migrate` comes before). */
  readonly closeAt: number;
  readonly limiter: ConnectionLimiter;
  phase: Phase;
  lastSeenAt: number;
  room: LocalRoom | null;
  playerId: string | null;
  /** Room version of this player's welcome snapshot; only later events are sent. */
  sinceVersion: number;
  /** Latest state, pre-encoded for relaying. */
  latest: string | null;
  /** The latest state has not been relayed to the room's members on this instance yet. */
  freshLocal: boolean;
  /** The latest state has not been published to other instances yet. */
  freshRemote: boolean;
  /** Serialises the asynchronous work of this connection. */
  chain: Promise<void>;
  pending: number;
  /** The seat moved to another connection (or is gone): closing this one must not touch it. */
  detachedFromSeat: boolean;
  closeRequested: boolean;
  /**
   * Frames withheld while another connection is trying to resume this one's seat: dropped if it
   * succeeds (its welcome covers them), sent if it fails. Null when nothing is being withheld.
   */
  held: string[] | null;
  timers: ReturnType<typeof setTimeout>[];
}

/** A room as seen by this instance: its members connected here and what is known about the rest. */
interface LocalRoom {
  readonly code: string;
  readonly members: Map<string, Conn>;
  /** Latest states of players connected to other instances. */
  readonly remote: Map<string, { entry: string; fresh: boolean }>;
  /** Most recent envelopes, replayed to a member whose welcome raced with them. */
  readonly recent: RoomEnvelope[];
  /** True while another instance also holds sockets of this room. */
  multi: boolean;
  /** Members plus connections still joining. The room is dropped when it reaches zero. */
  refs: number;
  ready: Promise<void>;
  unsubscribe: (() => Promise<void>) | null;
}

const OPEN = 1;
const RECENT_ENVELOPES = 64;
/** Above this much unsent data a member gets no state frames (they would only pile up). */
const STATE_SKIP_BUFFER_BYTES = 256 * 1024;
/** Above this much unsent data the connection is cut. */
const MAX_BUFFER_BYTES = 4 * 1024 * 1024;
const MAX_PENDING_TASKS = 32;
const MAX_HELD_FRAMES = 256;
const SWEEP_INTERVAL_MS = 5_000;
const CLOSE_TIMEOUT_MS = 3_000;
/** Closing this long before a deadline the platform announced leaves time for a clean close. */
export const DEADLINE_MARGIN_MS = 5_000;
const FAULT_LOG_INTERVAL_MS = 10_000;

const MESSAGES: Record<Exclude<ErrorCode, 'bad-message' | 'nick-invalid' | 'version-mismatch'>, string> = {
  'room-full': 'This room is full (16 players).',
  'room-not-found': 'No room with this code. It may have closed.',
  'rate-limited': 'Too many requests. Slow down and try again shortly.',
  'no-redis': 'Multiplayer is not configured on this deployment (no Redis database is connected).',
  'not-host': 'Only the host can send everyone to a place.',
  'server-closing': 'The server is restarting. Reconnecting…',
  'server-error': 'The multiplayer service had a problem. Reconnecting…',
};

function unref(timer: ReturnType<typeof setTimeout>): void {
  if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
    timer.unref();
  }
}

/** A text frame as a string or bytes for the decoder; null for binary frames. */
function frameData(data: unknown, isBinary: boolean): string | Uint8Array | null {
  if (isBinary) {
    return null;
  }
  if (typeof data === 'string' || data instanceof Uint8Array) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (Array.isArray(data) && data.every((part) => part instanceof Uint8Array)) {
    return Buffer.concat(data);
  }
  return null;
}

function eventFrame(event: RoomEvent): string | null {
  switch (event.e) {
    case 'join':
      return encodeServer({ type: 'playerJoined', player: event.p });
    case 'leave':
      return encodeServer({ type: 'playerLeft', playerId: event.id });
    case 'host':
      return encodeServer({ type: 'hostChanged', hostId: event.id });
    case 'ac':
      return encodeServer({ type: 'aircraftChanged', playerId: event.id, aircraft: event.a });
    case 'chat':
    case 'goto':
      return encodeServer(eventMessage(event));
    case 'resume':
    case 'closed':
      return null;
  }
}

/**
 * The room server of one instance (one Vercel Function instance, or the local development
 * server). Holds the sockets accepted by this instance, validates and rate-limits what they
 * send, relays player states at a fixed rate, and coordinates with the other instances through
 * the RoomStore: seats, hosts and chat live in the store, and events arrive on room channels.
 */
export class RoomHub {
  readonly instanceId: string;
  readonly rooms: Rooms;
  private readonly config: ServerConfig;
  private readonly now: () => number;
  private readonly conns = new Map<string, Conn>();
  private readonly local = new Map<string, LocalRoom>();
  private readonly reapTimers = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();
  /** Connections that closed and whose seat is being put into its grace period right now. */
  private readonly settling = new Map<string, Promise<void>>();
  private intervals: ReturnType<typeof setInterval>[] = [];
  private heartbeatRunning = false;
  private closing = false;
  private lastFaultLogAt = 0;

  constructor(options: RoomHubOptions) {
    this.config = options.config ?? DEFAULT_SERVER_CONFIG;
    this.now = options.now ?? Date.now;
    this.instanceId = options.instanceId ?? randomInstanceId();
    this.rooms = new Rooms(options.store, this.instanceId, this.config, this.now);
  }

  /** Counters for health endpoints and tests. */
  stats(): { instanceId: string; store: RoomStore['kind']; connections: number; rooms: number } {
    return {
      instanceId: this.instanceId,
      store: this.rooms.store.kind,
      connections: this.conns.size,
      rooms: this.local.size,
    };
  }

  /* ---------------------------------------------------------------------------------------- *
   * Connection lifecycle
   * ---------------------------------------------------------------------------------------- */

  /** Takes over a freshly accepted socket. */
  attach(socket: HubSocket, meta: ConnectionMeta): void {
    const now = this.now();
    const acceptedAt = meta.acceptedAt ?? now;
    let closeAt = acceptedAt + this.config.maxLifetimeMs;
    if (meta.deadlineAt !== undefined && Number.isFinite(meta.deadlineAt)) {
      closeAt = Math.min(closeAt, meta.deadlineAt - DEADLINE_MARGIN_MS);
    }
    const conn: Conn = {
      id: randomConnectionId(),
      socket,
      ip: meta.ip,
      acceptedAt,
      closeAt,
      limiter: new ConnectionLimiter(now),
      phase: 'new',
      lastSeenAt: now,
      room: null,
      playerId: null,
      sinceVersion: 0,
      latest: null,
      freshLocal: false,
      freshRemote: false,
      chain: Promise.resolve(),
      pending: 0,
      detachedFromSeat: false,
      closeRequested: false,
      held: null,
      timers: [],
    };
    socket.on('message', (data, isBinary) => this.onMessage(conn, data, isBinary));
    socket.on('close', () => this.onClose(conn));
    // `ws` reports a failed socket with 'error' followed by 'close'; the close does the work.
    socket.on('error', () => undefined);

    if (this.closing) {
      this.reject(conn, 'server-closing', CloseCode.GoingAway);
      return;
    }
    this.conns.set(conn.id, conn);
    this.startIntervals();
    this.scheduleLifetime(conn);
    this.enqueue(conn, async () => {
      if (!(await this.rooms.allow('conn', conn.ip, this.config.ipConnectionsPerMinute))) {
        this.reject(conn, 'rate-limited', CloseCode.PolicyViolation);
      }
    });
  }

  /** `migrate` ahead of the deadline, then a normal close at the deadline. */
  private scheduleLifetime(conn: Conn): void {
    const untilClose = Math.max(0, conn.closeAt - this.now());
    const untilMigrate = untilClose - this.config.migrateLeadMs;
    if (this.config.migrateLeadMs > 0 && untilMigrate > 0) {
      const timer = setTimeout(() => {
        const left = Math.max(0, conn.closeAt - this.now());
        this.send(conn, encodeServer({ type: 'migrate', closesInMs: left }));
      }, untilMigrate);
      unref(timer);
      conn.timers.push(timer);
    }
    const timer = setTimeout(() => this.close(conn, CloseCode.Normal, 'deadline'), untilClose);
    unref(timer);
    conn.timers.push(timer);
  }

  private send(conn: Conn, frame: string): void {
    if (conn.socket.readyState !== OPEN) {
      return;
    }
    if (conn.held) {
      if (conn.held.length < MAX_HELD_FRAMES) {
        conn.held.push(frame);
      }
      return;
    }
    try {
      conn.socket.send(frame);
    } catch {
      // The socket died between the check and the write; its 'close' event cleans up.
    }
  }

  private sendMessage(conn: Conn, message: ServerMessage): void {
    this.send(conn, encodeServer(message));
  }

  private sendError(conn: Conn, code: keyof typeof MESSAGES, message: string = MESSAGES[code]): void {
    this.sendMessage(conn, { type: 'error', code, message });
  }

  /** Asks the socket to close; cuts it if the peer does not complete the handshake. */
  private close(conn: Conn, code: CloseCodeValue, reason: string): void {
    if (conn.closeRequested) {
      return;
    }
    conn.closeRequested = true;
    try {
      conn.socket.close(code, reason);
    } catch {
      conn.socket.terminate?.();
    }
    const timer = setTimeout(() => {
      if (this.conns.has(conn.id)) {
        conn.socket.terminate?.();
        // A socket that cannot even be terminated must not keep its seat.
        this.onClose(conn);
      }
    }, CLOSE_TIMEOUT_MS);
    unref(timer);
    conn.timers.push(timer);
  }

  /** Refuses a connection: tells it why, then closes it. */
  private reject(
    conn: Conn,
    code: ErrorCode,
    closeCode: CloseCodeValue = CloseCode.Rejected,
    message: string = MESSAGES[code as keyof typeof MESSAGES] ?? code,
  ): void {
    this.sendMessage(conn, { type: 'error', code, message });
    this.close(conn, closeCode, code);
  }

  private isClosed(conn: Conn): boolean {
    return conn.phase === 'closed';
  }

  private onClose(conn: Conn): void {
    if (this.isClosed(conn)) {
      return;
    }
    conn.phase = 'closed';
    for (const timer of conn.timers) {
      clearTimeout(timer);
    }
    conn.timers = [];
    this.conns.delete(conn.id);
    const room = conn.room;
    const playerId = conn.playerId;
    if (room && playerId) {
      const keepSeat = !conn.detachedFromSeat;
      this.detach(conn);
      if (keepSeat) {
        this.settle(conn.id, room.code, playerId);
      }
    }
    if (this.conns.size === 0) {
      this.stopIntervals();
    }
  }

  /** Starts the grace period of a seat whose socket closed. */
  private settle(connId: string, code: string, playerId: string): void {
    const work = this.rooms
      .disconnect(code, playerId, connId)
      .then((pulse) => this.applyPulse(code, pulse))
      .catch((error: unknown) => this.fault('recording a disconnect', error))
      .finally(() => {
        this.settling.delete(connId);
      });
    this.settling.set(connId, work);
  }

  /** Removes a connection from its room on this instance. Does not touch the seat. */
  private detach(conn: Conn): void {
    const room = conn.room;
    if (!room) {
      return;
    }
    conn.room = null;
    conn.detachedFromSeat = true;
    if (conn.playerId && room.members.get(conn.playerId) === conn) {
      room.members.delete(conn.playerId);
    }
    this.release(room);
  }

  /** The seat of this connection now belongs to a newer connection. */
  private supersede(conn: Conn): void {
    conn.held = null;
    this.detach(conn);
    this.close(conn, CloseCode.Superseded, 'superseded');
  }

  /** The seat of this connection is gone although the socket is alive: make the client start over. */
  private evict(conn: Conn): void {
    this.detach(conn);
    this.reject(conn, 'server-error', CloseCode.InternalError);
  }

  private fault(what: string, error: unknown): void {
    const now = Date.now();
    if (now - this.lastFaultLogAt >= FAULT_LOG_INTERVAL_MS) {
      this.lastFaultLogAt = now;
      console.error(`[open-skies] room hub: ${what} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Runs `task` after the connection's earlier asynchronous work. */
  private enqueue(conn: Conn, task: () => Promise<void>): void {
    conn.pending += 1;
    conn.chain = conn.chain
      .then(task)
      .catch((error: unknown) => {
        this.fault('handling a message', error);
        if (!this.isClosed(conn)) {
          if (conn.phase === 'joined') {
            this.sendError(conn, 'server-error');
          } else {
            this.reject(conn, 'server-error', CloseCode.InternalError);
          }
        }
      })
      .finally(() => {
        conn.pending -= 1;
      });
  }

  /* ---------------------------------------------------------------------------------------- *
   * Rooms on this instance
   * ---------------------------------------------------------------------------------------- */

  /** Makes sure this instance listens to a room, and counts one more user of it. */
  private async acquire(code: string): Promise<LocalRoom> {
    let room = this.local.get(code);
    if (!room) {
      const created: LocalRoom = {
        code,
        members: new Map(),
        remote: new Map(),
        recent: [],
        multi: false,
        refs: 0,
        ready: Promise.resolve(),
        unsubscribe: null,
      };
      created.ready = this.rooms
        .subscribe(code, (message) => this.onChannelMessage(created, message))
        .then((unsubscribe) => {
          created.unsubscribe = unsubscribe;
        });
      this.local.set(code, created);
      room = created;
    }
    room.refs += 1;
    try {
      await room.ready;
    } catch (error) {
      this.release(room);
      throw error;
    }
    return room;
  }

  private release(room: LocalRoom): void {
    room.refs -= 1;
    if (room.refs > 0) {
      return;
    }
    if (this.local.get(room.code) === room) {
      this.local.delete(room.code);
    }
    room.ready
      .then(() => room.unsubscribe?.())
      .catch((error: unknown) => this.fault('leaving a room channel', error));
  }

  private applyPulse(code: string, pulse: RoomPulse): void {
    this.scheduleReap(code, pulse.nextExpiry);
    const room = this.local.get(code);
    if (room) {
      room.multi = pulse.instances.some((instance) => instance !== this.instanceId);
    }
  }

  /** Arms (or clears) the timer that announces players whose grace period ran out. */
  private scheduleReap(code: string, at: number | null): void {
    const existing = this.reapTimers.get(code);
    if (at === null) {
      if (existing) {
        clearTimeout(existing.timer);
        this.reapTimers.delete(code);
      }
      return;
    }
    if (existing) {
      if (existing.at === at) {
        return;
      }
      clearTimeout(existing.timer);
    }
    // Every instance serving the room arms this timer; the jitter spreads their attempts, and
    // whoever comes second finds nothing left to do.
    const delay = Math.max(0, at - this.now()) + 10 + Math.random() * 120;
    const timer = setTimeout(() => {
      this.reapTimers.delete(code);
      if (this.closing) {
        return;
      }
      this.rooms
        .reap(code)
        .then((pulse) => this.applyPulse(code, pulse))
        .catch((error: unknown) => this.fault('clearing expired seats', error));
    }, delay);
    unref(timer);
    this.reapTimers.set(code, { at, timer });
  }

  private onChannelMessage(room: LocalRoom, message: ChannelMessage): void {
    if (this.local.get(room.code) !== room) {
      return;
    }
    if (message.k === 'st') {
      this.onRemoteStates(room, message);
      return;
    }
    if (!Array.isArray(message.ev) || !Array.isArray(message.inst) || typeof message.v !== 'number') {
      return;
    }
    room.recent.push(message);
    if (room.recent.length > RECENT_ENVELOPES) {
      room.recent.shift();
    }
    room.multi = message.inst.some((instance) => instance !== this.instanceId);
    this.scheduleReap(room.code, message.next);
    for (const event of message.ev) {
      if (event.e === 'resume') {
        const holder = room.members.get(event.id);
        if (holder && holder.id !== event.cn) {
          this.supersede(holder);
        }
        continue;
      }
      if (event.e === 'leave') {
        room.remote.delete(event.id);
        const holder = room.members.get(event.id);
        if (holder) {
          this.evict(holder);
        }
      }
      const frame = eventFrame(event);
      if (frame === null) {
        continue;
      }
      for (const member of room.members.values()) {
        if (message.v > member.sinceVersion) {
          this.send(member, frame);
        }
      }
    }
  }

  private onRemoteStates(room: LocalRoom, message: Extract<ChannelMessage, { k: 'st' }>): void {
    if (message.i === this.instanceId || !Array.isArray(message.s)) {
      return;
    }
    for (const entry of message.s) {
      if (!Array.isArray(entry) || entry.length !== 2) {
        continue;
      }
      const id: unknown = entry[0];
      if (typeof id !== 'string' || !PLAYER_ID_PATTERN.test(id) || !Array.isArray(entry[1]) || room.members.has(id)) {
        continue;
      }
      room.remote.set(id, { entry: JSON.stringify(entry), fresh: true });
    }
  }

  /* ---------------------------------------------------------------------------------------- *
   * Incoming messages
   * ---------------------------------------------------------------------------------------- */

  private onMessage(conn: Conn, data: unknown, isBinary: boolean): void {
    if (this.isClosed(conn) || conn.closeRequested) {
      return;
    }
    const now = this.now();
    conn.lastSeenAt = now;
    if (!this.within(conn, conn.limiter.frame(now), false)) {
      return;
    }
    const frame = frameData(data, isBinary);
    const decoded = frame === null ? null : decodeClient(frame);
    if (decoded === null || !decoded.ok) {
      const code = decoded?.code ?? 'bad-message';
      const message = decoded?.message ?? 'binary frames are not part of the protocol';
      if (conn.phase === 'new' && code !== 'bad-message') {
        // A hello this server cannot accept: an old client build or an unusable nickname.
        this.reject(conn, code, CloseCode.Rejected, message);
        return;
      }
      this.sendMessage(conn, { type: 'error', code: 'bad-message', message });
      this.within(conn, conn.limiter.strike(now), false);
      return;
    }
    this.dispatch(conn, decoded.msg, now);
  }

  /** Applies a rate-limit verdict. Returns true when the message may be processed. */
  private within(conn: Conn, verdict: 'ok' | 'limited' | 'abusive', tell: boolean): boolean {
    if (verdict === 'ok') {
      return true;
    }
    if (verdict === 'abusive') {
      this.reject(conn, 'rate-limited', CloseCode.PolicyViolation);
    } else if (tell) {
      this.sendError(conn, 'rate-limited');
    }
    return false;
  }

  private allowed(conn: Conn, kind: MessageClass, now: number, tell: boolean): boolean {
    return this.within(conn, conn.limiter.message(kind, now), tell);
  }

  private dispatch(conn: Conn, msg: ClientMessage, now: number): void {
    if (msg.type === 'ping') {
      if (this.allowed(conn, 'ping', now, false)) {
        this.sendMessage(conn, { type: 'pong', clientTime: msg.clientTime, serverTime: now });
      }
      return;
    }
    if (msg.type === 'hello') {
      if (conn.phase !== 'new') {
        this.sendMessage(conn, { type: 'error', code: 'bad-message', message: 'hello was already sent' });
        this.within(conn, conn.limiter.strike(now), false);
        return;
      }
      conn.phase = 'joining';
      this.enqueue(conn, () => this.handleHello(conn, msg));
      return;
    }
    if (conn.phase === 'new') {
      this.sendMessage(conn, { type: 'error', code: 'bad-message', message: 'say hello first' });
      this.within(conn, conn.limiter.strike(now), false);
      return;
    }
    const room = conn.room;
    const playerId = conn.playerId;
    if (conn.phase !== 'joined' || !room || !playerId) {
      // Still joining (or already detached): nothing to apply the message to.
      return;
    }
    switch (msg.type) {
      case 'state':
        if (this.allowed(conn, 'state', now, false)) {
          conn.latest = encodeStateEntry(playerId, msg.state);
          conn.freshLocal = true;
          conn.freshRemote = true;
        }
        return;
      case 'chat':
        if (this.allowed(conn, 'chat', now, true) && this.hasRoomForTask(conn)) {
          this.enqueue(conn, async () => {
            const verdict = await this.rooms.chat(room.code, playerId, conn.id, msg.id, msg.text);
            if (verdict !== 'not-member') {
              this.sendMessage(conn, { type: 'chatAck', id: msg.id });
            }
          });
        }
        return;
      case 'goto':
        if (this.allowed(conn, 'goto', now, true) && this.hasRoomForTask(conn)) {
          this.enqueue(conn, async () => {
            const verdict = await this.rooms.goto(room.code, playerId, conn.id, msg);
            if (verdict === 'not-host') {
              this.sendError(conn, 'not-host');
            }
          });
        }
        return;
      case 'setAircraft':
        if (this.allowed(conn, 'aircraft', now, true) && this.hasRoomForTask(conn)) {
          this.enqueue(conn, () => this.rooms.setAircraft(room.code, playerId, conn.id, msg.aircraft));
        }
        return;
      case 'leave':
        this.detach(conn);
        this.enqueue(conn, async () => {
          try {
            this.applyPulse(room.code, await this.rooms.leave(room.code, playerId, conn.id));
          } finally {
            this.close(conn, CloseCode.Normal, 'left');
          }
        });
        return;
    }
  }

  /** Bounds the asynchronous work one connection can have queued. */
  private hasRoomForTask(conn: Conn): boolean {
    if (conn.pending < MAX_PENDING_TASKS) {
      return true;
    }
    this.within(conn, conn.limiter.strike(this.now()), true);
    return false;
  }

  private async handleHello(conn: Conn, hello: HelloMessage): Promise<void> {
    if (this.isClosed(conn) || conn.closeRequested) {
      return;
    }
    let code = hello.room;
    if (hello.create) {
      if (!(await this.rooms.allow('create', conn.ip, this.config.ipRoomCreatesPerMinute))) {
        this.reject(conn, 'rate-limited');
        return;
      }
      code = await this.rooms.createRoom(hello.create.public);
    }
    if (code === undefined) {
      this.reject(conn, 'bad-message');
      return;
    }

    // Listen before sitting down, so that no event between the snapshot and the first frame is lost.
    const room = await this.acquire(code);
    // If the seat to resume is held by a connection on this very instance (make-before-break
    // that landed here again), that connection must not be sent anything newer than the
    // snapshot the new one is about to get; its frames wait until the outcome is known.
    const holder = hello.resume ? room.members.get(hello.resume.playerId) : undefined;
    if (holder && !holder.held) {
      holder.held = [];
    }
    let outcome: Awaited<ReturnType<Rooms['join']>>;
    try {
      const who = { nick: hello.nick, aircraft: hello.aircraft, connId: conn.id };
      outcome = hello.resume ? await this.rooms.resume(code, { ...who, ...hello.resume }) : await this.rooms.join(code, who);
    } catch (error) {
      this.unhold(holder);
      this.release(room);
      throw error;
    }
    if (!(outcome.ok && outcome.resumed)) {
      this.unhold(holder);
    }
    if (!outcome.ok) {
      this.release(room);
      this.reject(conn, outcome.code);
      return;
    }
    if (this.isClosed(conn) || conn.closeRequested) {
      // The socket went away while it was being seated: the seat starts its grace period.
      this.release(room);
      this.settle(conn.id, code, outcome.playerId);
      return;
    }
    this.seat(conn, room, outcome);
  }

  /** Sends what was withheld from a connection whose seat was, after all, not taken over. */
  private unhold(conn: Conn | undefined): void {
    const frames = conn?.held;
    if (!conn || !frames) {
      return;
    }
    conn.held = null;
    for (const frame of frames) {
      this.send(conn, frame);
    }
  }

  private seat(conn: Conn, room: LocalRoom, grant: SeatGrant): void {
    const previous = room.members.get(grant.playerId);
    if (previous && previous !== conn) {
      this.supersede(previous);
    }
    conn.room = room;
    conn.playerId = grant.playerId;
    conn.sinceVersion = grant.version;
    conn.detachedFromSeat = false;
    room.members.set(grant.playerId, conn);
    room.remote.delete(grant.playerId);
    this.applyPulse(room.code, { exists: true, instances: grant.instances, nextExpiry: grant.nextExpiry });
    this.sendMessage(conn, {
      type: 'welcome',
      version: PROTOCOL_VERSION,
      you: grant.playerId,
      secret: grant.secret,
      resumed: grant.resumed,
      serverTime: this.now(),
      room: grant.room,
      lastSeq: grant.lastSeq,
      backlog: grant.backlog,
    });
    // Events that reached this instance while the seat was being granted.
    for (const envelope of room.recent) {
      if (envelope.v <= grant.version) {
        continue;
      }
      for (const event of envelope.ev) {
        const frame = eventFrame(event);
        if (frame !== null) {
          this.send(conn, frame);
        }
      }
    }
    conn.phase = 'joined';
  }

  /* ---------------------------------------------------------------------------------------- *
   * Periodic work
   * ---------------------------------------------------------------------------------------- */

  private startIntervals(): void {
    if (this.intervals.length > 0) {
      return;
    }
    const every = (ms: number, task: () => void) => {
      const timer = setInterval(task, ms);
      unref(timer);
      this.intervals.push(timer);
    };
    every(1000 / this.config.stateHz, () => this.relayStates());
    every(1000 / this.config.redisStateHz, () => this.publishStates());
    every(this.config.heartbeatMs, () => void this.heartbeat());
    every(Math.min(SWEEP_INTERVAL_MS, this.config.idleTimeoutMs / 2), () => this.sweep());
  }

  private stopIntervals(): void {
    for (const timer of this.intervals) {
      clearInterval(timer);
    }
    this.intervals = [];
  }

  /** Sends every member the states of the other players that changed since the last tick. */
  private relayStates(): void {
    for (const room of this.local.values()) {
      if (room.members.size === 0) {
        continue;
      }
      const ids: string[] = [];
      const entries: string[] = [];
      for (const [id, member] of room.members) {
        if (member.freshLocal && member.latest !== null) {
          member.freshLocal = false;
          ids.push(id);
          entries.push(member.latest);
        }
      }
      for (const [id, remote] of room.remote) {
        if (remote.fresh) {
          remote.fresh = false;
          ids.push(id);
          entries.push(remote.entry);
        }
      }
      if (entries.length === 0) {
        continue;
      }
      let everything: string | null = null;
      for (const [id, member] of room.members) {
        if (member.phase !== 'joined' || member.socket.readyState !== OPEN) {
          continue;
        }
        const buffered = member.socket.bufferedAmount;
        if (buffered > MAX_BUFFER_BYTES) {
          member.socket.terminate?.();
          continue;
        }
        if (buffered > STATE_SKIP_BUFFER_BYTES) {
          continue;
        }
        const own = ids.indexOf(id);
        if (own === -1) {
          everything ??= encodeStatesFrame(entries);
          this.send(member, everything);
        } else if (entries.length > 1) {
          this.send(member, encodeStatesFrame(entries.filter((_, index) => index !== own)));
        }
      }
    }
  }

  /** Publishes this instance's fresh states, only for rooms that other instances also serve. */
  private publishStates(): void {
    for (const room of this.local.values()) {
      if (!room.multi) {
        continue;
      }
      const entries: string[] = [];
      for (const member of room.members.values()) {
        if (member.freshRemote && member.latest !== null) {
          member.freshRemote = false;
          entries.push(member.latest);
        }
      }
      if (entries.length > 0) {
        this.rooms.publishStates(room.code, entries).catch((error: unknown) => this.fault('publishing states', error));
      }
    }
  }

  /** True for connections whose seat this instance vouches for. */
  private readonly vouched = {
    has: (connId: string): boolean => this.conns.has(connId) || this.settling.has(connId),
  };

  private async heartbeat(): Promise<void> {
    if (this.heartbeatRunning || this.closing) {
      return;
    }
    this.heartbeatRunning = true;
    try {
      for (const room of [...this.local.values()]) {
        if (room.members.size === 0) {
          continue;
        }
        try {
          const pulse = await this.rooms.heartbeat(room.code, this.vouched);
          if (pulse.exists) {
            this.applyPulse(room.code, pulse);
          } else {
            for (const member of [...room.members.values()]) {
              this.evict(member);
            }
          }
        } catch (error) {
          this.fault('refreshing a room', error);
        }
      }
    } finally {
      this.heartbeatRunning = false;
    }
  }

  /** Closes connections that never said hello or went silent. */
  private sweep(): void {
    const now = this.now();
    for (const conn of [...this.conns.values()]) {
      if (conn.phase === 'new' && now - conn.acceptedAt > this.config.helloTimeoutMs) {
        this.close(conn, CloseCode.Idle, 'no hello');
      } else if (now - conn.lastSeenAt > this.config.idleTimeoutMs) {
        this.close(conn, CloseCode.Idle, 'idle');
      }
    }
  }

  /* ---------------------------------------------------------------------------------------- *
   * Shutdown and fault injection
   * ---------------------------------------------------------------------------------------- */

  /**
   * Stops serving: tells every client to reconnect elsewhere and puts their seats into the grace
   * period. Resolves when the seats are recorded. The store stays open; its owner closes it.
   */
  async shutdown(): Promise<void> {
    this.closing = true;
    for (const conn of [...this.conns.values()]) {
      this.sendError(conn, 'server-closing');
      this.close(conn, CloseCode.GoingAway, 'server-closing');
      this.onClose(conn);
    }
    this.stopIntervals();
    for (const { timer } of this.reapTimers.values()) {
      clearTimeout(timer);
    }
    this.reapTimers.clear();
    await Promise.allSettled([...this.settling.values()]);
  }

  /**
   * Cuts a player's socket without a closing handshake, as a network failure would.
   * For fault-injection tests; returns whether the player was connected here.
   */
  terminatePlayer(playerId: string): boolean {
    for (const conn of this.conns.values()) {
      if (conn.playerId === playerId && conn.phase === 'joined') {
        conn.socket.terminate?.();
        return true;
      }
    }
    return false;
  }
}

/**
 * Answers a socket that cannot be served at all (for example: no Redis on Vercel) with the
 * stable error code and a readable message, then closes it.
 */
export function refuseSocket(socket: Pick<HubSocket, 'send' | 'close'>, code: ErrorCode, message: string): void {
  try {
    socket.send(encodeServer({ type: 'error', code, message }));
    socket.close(CloseCode.Rejected, code);
  } catch {
    // Already gone.
  }
}
