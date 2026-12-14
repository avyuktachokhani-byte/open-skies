import type { AircraftId } from '@/sim/types';
import {
  CHAT_QUEUE_MAX,
  type ChatMessage,
  clampPlayerState,
  CloseCode,
  decodeServer,
  encodeClient,
  type ErrorCode,
  type GotoMessage,
  type PlayerInfo,
  type PlayerState,
  PROTOCOL_VERSION,
  type RoomEventMessage,
  sanitizeChat,
  sanitizeLabel,
  sanitizeNick,
  type ServerMessage,
  STATE_HZ,
  type WelcomeMessage,
} from '@/shared/protocol';
import { backoffDelay } from './backoff';
import { type RemotePose, SnapshotBuffer } from './snapshotBuffer';

/**
 * Multiplayer client. Framework-free: runs in browsers and in Node 22 on the global WebSocket.
 *
 * It keeps a seat in a room alive across everything a serverless WebSocket does to it:
 *  - connections are closed every five minutes: the server announces it (`migrate`), the client
 *    opens a second socket, resumes its seat there and only then drops the first one
 *    (make-before-break), so nothing is missed and listeners notice nothing;
 *  - abrupt closes: reconnect with exponential backoff and jitter, resume with the player id and
 *    secret from the welcome, on whichever server instance answers;
 *  - chat sent while the connection is down is queued and delivered exactly once afterwards;
 *    chat and "go to" events carry a room sequence number, so none is shown twice or out of
 *    order, and those missed during a gap are replayed by the server.
 */

export type NetStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'offline';

export interface NetStatusEvent {
  status: NetStatus;
  /**
   * Why, for `reconnecting` and `offline`: a protocol error code (`room-full`, `room-not-found`,
   * `version-mismatch`, `nick-invalid`, `no-redis`, …), `left`, `connection-lost` or `unreachable`.
   */
  reason?: ErrorCode | 'left' | 'connection-lost' | 'unreachable';
  /** Text suitable for showing to the player. */
  message?: string;
  /** While reconnecting: which attempt comes next (1 = first) and how long until it starts. */
  attempt?: number;
  retryInMs?: number;
}

export interface NetRoom {
  code: string;
  public: boolean;
  hostId: string;
  /** This client's player id. */
  you: string;
  isHost: boolean;
}

export interface NetPlayer extends PlayerInfo {
  isYou: boolean;
  isHost: boolean;
  /** Latest state received for this player (never set for yourself). */
  state: PlayerState | null;
}

export interface NetLatency {
  /** Round-trip time to the server, ms (smoothed). */
  rttMs: number;
  /** Server clock minus local clock, ms, from the best recent sample. */
  clockOffsetMs: number;
}

export interface NetEvents {
  status: NetStatusEvent;
  /** The room this client is in, or null. Fires when it changes (including a new host). */
  room: NetRoom | null;
  /** The player list. Fires when someone joins, leaves, changes aircraft, or the host changes. */
  players: readonly NetPlayer[];
  chat: ChatMessage;
  /** The host sent everyone to a place. */
  goto: GotoMessage;
  /** A problem reported by the server. `fatal` errors end the session (status goes offline). */
  error: { code: ErrorCode; message: string; fatal: boolean };
  latency: NetLatency;
}

export interface ConnectOptions {
  /**
   * WebSocket URL (see defaultWsUrl()). A function is called for every connection attempt with
   * the number of sockets opened so far; tests use it to land on different servers.
   */
  url: string | ((connectionIndex: number) => string);
  nick: string;
  aircraft: AircraftId;
  /** Join the room with this code … */
  room?: string;
  /** … or create a new room. Exactly one of `room` and `create` must be given. */
  create?: { public: boolean };
}

/** The part of the WebSocket API the client uses. */
export interface SocketLike {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface NetClientOptions {
  /** Creates a socket. Default: the global WebSocket. */
  createSocket?: (url: string) => SocketLike;
  /** Wall clock, ms since the epoch. Default: Date.now. */
  now?: () => number;
  /** Monotonic clock for interpolation, ms. Default: performance.now. */
  monotonicNow?: () => number;
  /** Source of jitter, [0, 1). Default: Math.random. */
  random?: () => number;
  pingIntervalMs?: number;
  /** A connection that delivers nothing for this long is considered dead. */
  silenceTimeoutMs?: number;
  /** A connection attempt that gets no welcome within this time is abandoned. */
  connectTimeoutMs?: number;
}

const SOCKET_OPEN = 1;
const STATE_INTERVAL_MS = 1000 / STATE_HZ;
/** With this much unsent data the network is stalled: skip state frames instead of queueing them. */
const STATE_SKIP_BUFFER_BYTES = 16 * 1024;
const LATENCY_WINDOW = 8;

/** Errors after which trying again cannot help. */
const FATAL_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'room-full',
  'room-not-found',
  'version-mismatch',
  'nick-invalid',
  'no-redis',
]);

type Purpose = 'primary' | 'migration';

interface Link {
  socket: SocketLike;
  purpose: Purpose;
  /** The server accepted the hello on this socket. */
  welcomed: boolean;
  /** This socket is finished; whatever it still delivers is ignored. */
  retired: boolean;
  lastReceivedAt: number;
  connectTimer: ReturnType<typeof setTimeout> | null;
}

interface Session {
  playerId: string;
  secret: string;
  roomCode: string;
}

type Listener<K extends keyof NetEvents> = (payload: NetEvents[K]) => void;

export class NetClient {
  /** Interpolated poses of the other players; fed automatically from incoming states. */
  readonly snapshots = new SnapshotBuffer();

  private readonly createSocket: (url: string) => SocketLike;
  private readonly now: () => number;
  private readonly monotonicNow: () => number;
  private readonly random: () => number;
  private readonly pingIntervalMs: number;
  private readonly silenceTimeoutMs: number;
  private readonly connectTimeoutMs: number;

  private readonly listeners: { [K in keyof NetEvents]: Set<Listener<K>> } = {
    status: new Set(),
    room: new Set(),
    players: new Set(),
    chat: new Set(),
    goto: new Set(),
    error: new Set(),
    latency: new Set(),
  };

  private statusEvent: NetStatusEvent = { status: 'idle' };
  private intent: ConnectOptions | null = null;
  private session: Session | null = null;
  private aircraft: AircraftId = 'c172s';
  /** The welcomed socket in use. */
  private active: Link | null = null;
  /** A socket being established: the first one, a reconnect, or a migration target. */
  private pending: Link | null = null;
  private socketsOpened = 0;
  private attempt = 0;
  private migrationAttempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  private roomInfo: NetRoom | null = null;
  private roster = new Map<string, NetPlayer>();
  private rosterList: readonly NetPlayer[] = [];
  /** Sequence number of the last chat / goto event delivered to listeners. */
  private lastSeq = 0;
  private chatId = 0;
  private chatQueue: { id: number; text: string }[] = [];
  private nextStateAt = 0;
  private rttSamples: { rtt: number; offset: number }[] = [];
  private latencyValue: NetLatency | null = null;

  constructor(options: NetClientOptions = {}) {
    this.createSocket = options.createSocket ?? ((url) => new WebSocket(url) as unknown as SocketLike);
    this.now = options.now ?? Date.now;
    this.monotonicNow = options.monotonicNow ?? (() => performance.now());
    this.random = options.random ?? Math.random;
    this.pingIntervalMs = options.pingIntervalMs ?? 5_000;
    this.silenceTimeoutMs = options.silenceTimeoutMs ?? 15_000;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 10_000;
  }

  /* ---------------------------------------------------------------------------------------- *
   * Public API
   * ---------------------------------------------------------------------------------------- */

  /** Subscribes to an event. Returns the function that unsubscribes. */
  on<K extends keyof NetEvents>(event: K, listener: Listener<K>): () => void {
    this.listeners[event].add(listener);
    return () => {
      this.listeners[event].delete(listener);
    };
  }

  get status(): NetStatus {
    return this.statusEvent.status;
  }

  /** The latest status event (status with reason and retry details). */
  get statusDetail(): NetStatusEvent {
    return this.statusEvent;
  }

  get room(): NetRoom | null {
    return this.roomInfo;
  }

  /** Everyone in the room including yourself, in join order. */
  get players(): readonly NetPlayer[] {
    return this.rosterList;
  }

  get latency(): NetLatency | null {
    return this.latencyValue;
  }

  /** Chat messages accepted by sendChat that the server has not confirmed yet. */
  get pendingChatCount(): number {
    return this.chatQueue.length;
  }

  /**
   * Joins or creates a room and keeps the seat until leave(). Progress and failures arrive as
   * `status` events; a call while already connected leaves the current room first.
   */
  connect(options: ConnectOptions): void {
    if ((options.room === undefined) === (options.create === undefined)) {
      throw new Error('connect() needs exactly one of `room` and `create`');
    }
    const nick = sanitizeNick(options.nick);
    if (nick === null) {
      throw new Error('connect() needs a nickname of 1–20 visible characters');
    }
    if (this.intent) {
      this.leave();
    }
    this.intent = { ...options, nick };
    this.aircraft = options.aircraft;
    this.attempt = 0;
    this.setStatus({ status: 'connecting' });
    this.open('primary');
  }

  /** Leaves the room and stops reconnecting. Safe to call in any state. */
  leave(): void {
    if (!this.intent) {
      return;
    }
    const link = this.active;
    if (link && link.socket.readyState === SOCKET_OPEN) {
      this.transmit(link, encodeClient({ type: 'leave' }));
    }
    this.end({ status: 'offline', reason: 'left' });
  }

  /**
   * Publishes this player's state. Call it every frame: it sends at most 15 times per second
   * and silently drops the call while the connection is not usable. Returns whether it sent.
   */
  sendState(state: PlayerState): boolean {
    const link = this.active;
    if (!link || link.socket.readyState !== SOCKET_OPEN) {
      return false;
    }
    const now = this.monotonicNow();
    if (now < this.nextStateAt - 0.5) {
      return false;
    }
    // Keep the long-run rate exact when frames do not line up with the send interval, without
    // bursting to catch up after a stall.
    this.nextStateAt = now - this.nextStateAt > STATE_INTERVAL_MS ? now + STATE_INTERVAL_MS : this.nextStateAt + STATE_INTERVAL_MS;
    if (link.socket.bufferedAmount > STATE_SKIP_BUFFER_BYTES) {
      return false;
    }
    if (state.aircraft !== this.aircraft) {
      this.setAircraft(state.aircraft);
    }
    return this.transmit(link, encodeClient({ type: 'state', state: clampPlayerState(state) }));
  }

  /**
   * Sends a chat message; it appears through the `chat` event like everyone else's. While the
   * connection is down the message waits (up to 20 of them) and goes out after the reconnect.
   * Returns false when the text is empty or too long, or the queue is full.
   */
  sendChat(text: string): boolean {
    const clean = sanitizeChat(text);
    if (clean === null || !this.intent || this.chatQueue.length >= CHAT_QUEUE_MAX) {
      return false;
    }
    this.chatId += 1;
    const entry = { id: this.chatId, text: clean };
    this.chatQueue.push(entry);
    if (this.active) {
      this.transmit(this.active, encodeClient({ type: 'chat', ...entry }));
    }
    return true;
  }

  /** Host only: sends every player in the room to a place. Returns false when not possible. */
  gotoAll(target: { lat: number; lon: number; label: string }): boolean {
    const label = sanitizeLabel(target.label);
    if (
      !this.active ||
      !this.roomInfo?.isHost ||
      label === null ||
      !(Math.abs(target.lat) <= 90) ||
      !(Math.abs(target.lon) <= 180)
    ) {
      return false;
    }
    return this.transmit(this.active, encodeClient({ type: 'goto', lat: target.lat, lon: target.lon, label }));
  }

  /** Tells the room which aircraft this player flies now. */
  setAircraft(aircraft: AircraftId): void {
    this.aircraft = aircraft;
    this.announceAircraft();
  }

  /** Interpolated pose of another player for the current frame, or null when unknown. */
  samplePlayer(id: string, out?: RemotePose): RemotePose | null {
    return this.snapshots.sample(id, this.monotonicNow(), out);
  }

  /* ---------------------------------------------------------------------------------------- *
   * Events and state
   * ---------------------------------------------------------------------------------------- */

  private emit<K extends keyof NetEvents>(event: K, payload: NetEvents[K]): void {
    for (const listener of [...this.listeners[event]]) {
      listener(payload);
    }
  }

  private setStatus(event: NetStatusEvent): void {
    this.statusEvent = event;
    this.emit('status', event);
  }

  private publishRoom(room: NetRoom | null): void {
    const before = this.roomInfo;
    this.roomInfo = room;
    if (
      before?.code !== room?.code ||
      before?.hostId !== room?.hostId ||
      before?.you !== room?.you ||
      before?.public !== room?.public
    ) {
      this.emit('room', room);
    }
  }

  private publishPlayers(): void {
    const hostId = this.roomInfo?.hostId;
    const you = this.roomInfo?.you;
    this.rosterList = [...this.roster.values()]
      .map((player) => {
        player.isHost = player.id === hostId;
        player.isYou = player.id === you;
        return player;
      })
      .sort((a, b) => a.order - b.order);
    this.emit('players', this.rosterList);
  }

  /** Ends the session: closes sockets, forgets the seat, reports the final status. */
  private end(status: NetStatusEvent): void {
    this.intent = null;
    this.session = null;
    this.clearRetry();
    this.stopPing();
    for (const link of [this.active, this.pending]) {
      if (link) {
        this.retire(link, CloseCode.Normal, 'done');
      }
    }
    this.active = null;
    this.pending = null;
    this.chatQueue = [];
    this.lastSeq = 0;
    this.rttSamples = [];
    this.latencyValue = null;
    this.snapshots.clear();
    const hadPlayers = this.roster.size > 0;
    this.roster = new Map();
    this.publishRoom(null);
    if (hadPlayers) {
      this.publishPlayers();
    } else {
      this.rosterList = [];
    }
    this.setStatus(status);
  }

  /* ---------------------------------------------------------------------------------------- *
   * Sockets
   * ---------------------------------------------------------------------------------------- */

  private open(purpose: Purpose): void {
    const intent = this.intent;
    if (!intent) {
      return;
    }
    const url = typeof intent.url === 'function' ? intent.url(this.socketsOpened) : intent.url;
    this.socketsOpened += 1;
    let socket: SocketLike;
    try {
      socket = this.createSocket(url);
    } catch {
      // An unusable URL or a blocked connection (CSP): same handling as a failed attempt.
      this.attemptFailed(purpose);
      return;
    }
    const link: Link = {
      socket,
      purpose,
      welcomed: false,
      retired: false,
      lastReceivedAt: this.now(),
      connectTimer: null,
    };
    this.pending = link;
    link.connectTimer = setTimeout(() => {
      link.connectTimer = null;
      if (!link.welcomed && !link.retired) {
        this.retire(link, CloseCode.Normal, 'timeout');
        this.linkClosed(link);
      }
    }, this.connectTimeoutMs);

    socket.onopen = () => {
      if (!link.retired) {
        this.sendHello(link);
      }
    };
    socket.onmessage = (event) => {
      if (!link.retired) {
        this.receive(link, event.data);
      }
    };
    socket.onclose = () => {
      if (!link.retired) {
        link.retired = true;
        this.linkClosed(link);
      }
    };
    // Every failure also produces a close event, which does the work.
    socket.onerror = () => undefined;
  }

  private sendHello(link: Link): void {
    const intent = this.intent;
    if (!intent) {
      return;
    }
    const session = this.session;
    this.transmit(
      link,
      encodeClient({
        type: 'hello',
        version: PROTOCOL_VERSION,
        nick: intent.nick,
        aircraft: this.aircraft,
        ...(session
          ? {
              room: session.roomCode,
              resume: { playerId: session.playerId, secret: session.secret, lastSeq: this.lastSeq },
            }
          : intent.room !== undefined
            ? { room: intent.room }
            : { create: intent.create ?? { public: false } }),
      }),
    );
  }

  private transmit(link: Link, frame: string): boolean {
    if (link.socket.readyState !== SOCKET_OPEN) {
      return false;
    }
    try {
      link.socket.send(frame);
      return true;
    } catch {
      return false;
    }
  }

  /** Stops using a socket and closes it. Its remaining events are ignored. */
  private retire(link: Link, code: number, reason: string): void {
    link.retired = true;
    if (link.connectTimer !== null) {
      clearTimeout(link.connectTimer);
      link.connectTimer = null;
    }
    try {
      link.socket.close(code, reason);
    } catch {
      // Already closed.
    }
  }

  /** A socket that was in use (or being set up) is gone. */
  private linkClosed(link: Link): void {
    if (link.connectTimer !== null) {
      clearTimeout(link.connectTimer);
      link.connectTimer = null;
    }
    if (!this.intent) {
      return;
    }
    if (link === this.pending) {
      this.pending = null;
      this.attemptFailed(this.active ? 'migration' : 'primary');
      return;
    }
    if (link === this.active) {
      this.active = null;
      this.stopPing();
      if (this.pending) {
        // A migration is under way: its socket takes over as soon as it is welcomed, and
        // listeners need not hear about the old one closing first.
        this.pending.purpose = 'primary';
        return;
      }
      this.scheduleRetry('connection-lost');
    }
  }

  private attemptFailed(purpose: Purpose): void {
    if (purpose === 'migration' && this.active) {
      // The current socket still works; try again while there is time left before it closes.
      const delay = backoffDelay(this.migrationAttempt, this.random());
      this.migrationAttempt += 1;
      this.clearRetry();
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (this.active && !this.pending) {
          this.open('migration');
        }
      }, delay);
      return;
    }
    this.scheduleRetry(this.session ? 'connection-lost' : 'unreachable');
  }

  private scheduleRetry(reason: 'connection-lost' | 'unreachable'): void {
    if (!this.intent) {
      return;
    }
    const delay = backoffDelay(this.attempt, this.random());
    this.attempt += 1;
    this.clearRetry();
    this.setStatus({
      status: 'reconnecting',
      reason,
      message: reason === 'unreachable' ? 'Cannot reach the multiplayer server. Retrying…' : 'Connection lost. Reconnecting…',
      attempt: this.attempt,
      retryInMs: delay,
    });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.intent && !this.active && !this.pending) {
        this.open('primary');
      }
    }, delay);
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  /* ---------------------------------------------------------------------------------------- *
   * Incoming messages
   * ---------------------------------------------------------------------------------------- */

  private receive(link: Link, data: unknown): void {
    link.lastReceivedAt = this.now();
    const decoded = decodeServer(data);
    if (!decoded.ok) {
      // Not something this protocol version produces; a broken server build would log here.
      return;
    }
    const msg = decoded.msg;
    if (!link.welcomed) {
      if (msg.type === 'welcome') {
        this.adopt(link, msg);
      } else if (msg.type === 'error') {
        this.serverError(link, msg);
      }
      return;
    }
    if (link === this.active) {
      this.handle(msg);
    }
  }

  private serverError(link: Link, msg: Extract<ServerMessage, { type: 'error' }>): void {
    const fatal = FATAL_CODES.has(msg.code) && !(link.purpose === 'migration' && this.active !== null);
    this.emit('error', { code: msg.code, message: msg.message, fatal });
    if (fatal) {
      this.end({ status: 'offline', reason: msg.code, message: msg.message });
    }
    // Otherwise the server closes the socket (or keeps it), and the close handling decides.
  }

  /** The server accepted the hello on `link`: it becomes the socket in use. */
  private adopt(link: Link, welcome: WelcomeMessage): void {
    const previous = this.active;
    link.welcomed = true;
    link.purpose = 'primary';
    if (link.connectTimer !== null) {
      clearTimeout(link.connectTimer);
      link.connectTimer = null;
    }
    this.pending = null;
    this.active = link;
    if (previous) {
      // Make-before-break: the new socket holds the seat, now the old one can go.
      this.retire(previous, CloseCode.Normal, 'migrated');
    }
    this.clearRetry();
    this.attempt = 0;
    this.migrationAttempt = 0;

    const sameSeat = this.session?.playerId === welcome.you && this.session.roomCode === welcome.room.code;
    this.session = { playerId: welcome.you, secret: welcome.secret, roomCode: welcome.room.code };

    // The player list as the server has it now; states of players we already knew are kept.
    const roster = new Map<string, NetPlayer>();
    for (const info of welcome.room.players) {
      const known = this.roster.get(info.id);
      roster.set(info.id, { ...info, isYou: false, isHost: false, state: known?.state ?? null });
    }
    for (const id of this.roster.keys()) {
      if (!roster.has(id)) {
        this.snapshots.remove(id);
      }
    }
    const rosterChanged =
      roster.size !== this.roster.size ||
      [...roster.values()].some((player) => {
        const known = this.roster.get(player.id);
        return !known || known.nick !== player.nick || known.aircraft !== player.aircraft || known.order !== player.order;
      });
    const hostChanged = this.roomInfo?.hostId !== welcome.room.hostId || this.roomInfo?.you !== welcome.you;
    this.roster = roster;

    this.publishRoom({
      code: welcome.room.code,
      public: welcome.room.public,
      hostId: welcome.room.hostId,
      you: welcome.you,
      isHost: welcome.room.hostId === welcome.you,
    });
    if (this.statusEvent.status !== 'online') {
      this.setStatus({ status: 'online' });
    }
    if (rosterChanged || hostChanged) {
      this.publishPlayers();
    }

    // Events missed while away, then anything the room logged that the backlog no longer holds.
    if (sameSeat && welcome.resumed) {
      for (const event of welcome.backlog) {
        this.deliver(event);
      }
    }
    this.lastSeq = Math.max(sameSeat && welcome.resumed ? this.lastSeq : 0, welcome.lastSeq);

    for (const entry of this.chatQueue) {
      this.transmit(link, encodeClient({ type: 'chat', ...entry }));
    }
    this.announceAircraft();
    this.startPing();
  }

  private announceAircraft(): void {
    const link = this.active;
    const me = this.roomInfo ? this.roster.get(this.roomInfo.you) : undefined;
    if (link && me && me.aircraft !== this.aircraft) {
      // Shown at once locally; the server's aircraftChanged confirms it to everyone.
      me.aircraft = this.aircraft;
      this.transmit(link, encodeClient({ type: 'setAircraft', aircraft: this.aircraft }));
      this.publishPlayers();
    }
  }

  /** Hands a chat / goto event to listeners once, in sequence order. */
  private deliver(event: RoomEventMessage): void {
    if (event.seq <= this.lastSeq) {
      return;
    }
    this.lastSeq = event.seq;
    if (event.type === 'chat') {
      this.emit('chat', event);
    } else {
      this.emit('goto', event);
    }
  }

  private handle(msg: ServerMessage): void {
    switch (msg.type) {
      case 'states': {
        const receivedAt = this.monotonicNow();
        for (const { id, state } of msg.states) {
          const player = this.roster.get(id);
          if (player && !player.isYou) {
            player.state = state;
            this.snapshots.push(id, state, receivedAt);
          }
        }
        return;
      }
      case 'chat':
      case 'goto':
        this.deliver(msg);
        return;
      case 'chatAck':
        this.chatQueue = this.chatQueue.filter((entry) => entry.id > msg.id);
        return;
      case 'playerJoined':
        if (!this.roster.has(msg.player.id)) {
          this.roster.set(msg.player.id, { ...msg.player, isYou: false, isHost: false, state: null });
          this.publishPlayers();
        }
        return;
      case 'playerLeft':
        if (this.roster.delete(msg.playerId)) {
          this.snapshots.remove(msg.playerId);
          this.publishPlayers();
        }
        return;
      case 'hostChanged':
        if (this.roomInfo && this.roomInfo.hostId !== msg.hostId) {
          this.publishRoom({ ...this.roomInfo, hostId: msg.hostId, isHost: msg.hostId === this.roomInfo.you });
          this.publishPlayers();
        }
        return;
      case 'aircraftChanged': {
        const player = this.roster.get(msg.playerId);
        if (player && player.aircraft !== msg.aircraft && !player.isYou) {
          player.aircraft = msg.aircraft;
          this.publishPlayers();
        }
        return;
      }
      case 'migrate':
        if (!this.pending) {
          this.migrationAttempt = 0;
          this.open('migration');
        }
        return;
      case 'pong':
        this.onPong(msg.clientTime, msg.serverTime);
        return;
      case 'error':
        this.emit('error', { code: msg.code, message: msg.message, fatal: false });
        return;
      case 'welcome':
        return;
    }
  }

  /* ---------------------------------------------------------------------------------------- *
   * Latency, clock offset, liveness
   * ---------------------------------------------------------------------------------------- */

  private startPing(): void {
    this.stopPing();
    this.ping();
    this.pingTimer = setInterval(() => this.ping(), this.pingIntervalMs);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private ping(): void {
    const link = this.active;
    if (!link) {
      return;
    }
    const now = this.now();
    if (now - link.lastReceivedAt > this.silenceTimeoutMs) {
      // Nothing for too long (the server answers every ping): the connection is dead even if
      // the socket has not noticed. Do not wait for its close event.
      this.retire(link, CloseCode.Normal, 'silent');
      this.linkClosed(link);
      return;
    }
    this.transmit(link, encodeClient({ type: 'ping', clientTime: now }));
  }

  private onPong(clientTime: number, serverTime: number): void {
    const now = this.now();
    const rtt = now - clientTime;
    if (rtt < 0 || rtt > 60_000) {
      return;
    }
    this.rttSamples.push({ rtt, offset: serverTime - (clientTime + rtt / 2) });
    if (this.rttSamples.length > LATENCY_WINDOW) {
      this.rttSamples.shift();
    }
    // The sample with the shortest round trip had the most symmetric path: best offset estimate.
    const best = this.rttSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    const previous = this.latencyValue?.rttMs;
    this.latencyValue = {
      rttMs: previous === undefined ? rtt : previous + 0.3 * (rtt - previous),
      clockOffsetMs: best.offset,
    };
    this.emit('latency', this.latencyValue);
  }
}
