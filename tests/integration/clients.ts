import { NetClient, type NetClientOptions, type NetPlayer, type NetStatusEvent, type SocketLike } from '@/engine/net/netClient';
import {
  type ChatMessage,
  type ClientMessage,
  decodeServer,
  encodeClient,
  type GotoMessage,
  type PlayerState,
  type ServerMessage,
} from '@/shared/protocol';
import { waitFor } from './harness';

/** What happened on one socket a NetClient opened. */
export interface SocketTrace {
  url: string;
  openedAt: number;
  welcomedAt: number | null;
  closedAt: number | null;
  closeCode: number | null;
}

/**
 * A NetClient on Node's global WebSocket (the same API as in browsers), instrumented: every
 * socket it opens is traced, state frames are timed per sender, and its events are recorded.
 */
export class TracedClient {
  readonly client: NetClient;
  readonly sockets: SocketTrace[] = [];
  /** Arrival times (performance.now()) of state updates, per sending player. */
  readonly stateArrivals = new Map<string, number[]>();
  readonly statuses: NetStatusEvent[] = [];
  readonly chat: ChatMessage[] = [];
  readonly gotos: GotoMessage[] = [];
  readonly playerEvents: (readonly NetPlayer[])[] = [];
  readonly errors: { code: string; fatal: boolean }[] = [];

  constructor(options: NetClientOptions = {}) {
    this.client = new NetClient({
      createSocket: (url) => {
        const socket = new WebSocket(url);
        const trace: SocketTrace = { url, openedAt: performance.now(), welcomedAt: null, closedAt: null, closeCode: null };
        this.sockets.push(trace);
        socket.addEventListener('message', (event) => {
          const decoded = decodeServer(event.data);
          if (!decoded.ok) {
            return;
          }
          if (decoded.msg.type === 'welcome') {
            trace.welcomedAt = performance.now();
          } else if (decoded.msg.type === 'states') {
            const at = performance.now();
            for (const entry of decoded.msg.states) {
              const list = this.stateArrivals.get(entry.id) ?? [];
              list.push(at);
              this.stateArrivals.set(entry.id, list);
            }
          }
        });
        socket.addEventListener('close', (event) => {
          trace.closedAt = performance.now();
          trace.closeCode = event.code;
        });
        return socket as unknown as SocketLike;
      },
      ...options,
    });
    this.client.on('status', (event) => this.statuses.push(event));
    this.client.on('chat', (event) => this.chat.push(event));
    this.client.on('goto', (event) => this.gotos.push(event));
    this.client.on('players', (players) => this.playerEvents.push(players.map((p) => ({ ...p }))));
    this.client.on('error', (event) => this.errors.push({ code: event.code, fatal: event.fatal }));
  }

  get id(): string {
    const id = this.client.room?.you;
    if (!id) {
      throw new Error('not in a room');
    }
    return id;
  }

  get code(): string {
    const code = this.client.room?.code;
    if (!code) {
      throw new Error('not in a room');
    }
    return code;
  }

  async online(timeoutMs = 10_000): Promise<void> {
    await waitFor('client online', () => this.client.status === 'online', timeoutMs);
  }

  /** State updates received from `id` between two moments (performance.now() values). */
  arrivalsBetween(id: string, from: number, to: number): number {
    return (this.stateArrivals.get(id) ?? []).filter((at) => at >= from && at < to).length;
  }
}

/**
 * Makes clients fly: every 16 ms (a 60 fps render loop) each one calls sendState with a pose
 * moving along a straight line; NetClient throttles to 15 Hz. Returns the stop function.
 */
export function startFlying(pilots: TracedClient[]): () => void {
  const started = performance.now();
  const timer = setInterval(() => {
    const t = performance.now();
    const seconds = (t - started) / 1000;
    pilots.forEach((pilot, k) => {
      const state: PlayerState = {
        lat: 40 + k,
        lon: -3 + seconds * 0.0006,
        alt: 1500,
        heading: 90,
        pitch: 2,
        roll: 0,
        vn: 0,
        ve: 50,
        vd: 0,
        aircraft: pilot.client.players.find((p) => p.isYou)?.aircraft ?? 'c172s',
        gear: 0,
        flaps: 0,
        throttle: 0.7,
        onGround: false,
        t,
      };
      pilot.client.sendState(state);
    });
  }, 16);
  return () => clearInterval(timer);
}

/** A bare WebSocket speaking the protocol by hand, for what a well-behaved client never sends. */
export class RawClient {
  readonly messages: ServerMessage[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  private constructor(readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const decoded = decodeServer(event.data);
      if (decoded.ok) {
        this.messages.push(decoded.msg);
      }
    });
    this.closed = new Promise((resolve) => {
      socket.addEventListener('close', (event) => resolve({ code: event.code, reason: event.reason }));
    });
  }

  static open(url: string): Promise<RawClient> {
    const socket = new WebSocket(url);
    const client = new RawClient(socket);
    return new Promise((resolve, reject) => {
      socket.addEventListener('open', () => resolve(client), { once: true });
      socket.addEventListener('error', () => reject(new Error(`could not connect to ${url}`)), { once: true });
    });
  }

  send(message: ClientMessage | string): void {
    this.socket.send(typeof message === 'string' ? message : encodeClient(message));
  }

  of<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.messages.filter((message): message is Extract<ServerMessage, { type: T }> => message.type === type);
  }

  async next<T extends ServerMessage['type']>(type: T, timeoutMs = 5_000): Promise<Extract<ServerMessage, { type: T }>> {
    await waitFor(`a ${type} message`, () => this.of(type).length > 0, timeoutMs);
    return this.of(type)[0];
  }

  close(): void {
    this.socket.close();
  }
}
