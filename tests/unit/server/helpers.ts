import { vi } from 'vitest';
import {
  type ClientMessage,
  decodeServer,
  encodeClient,
  PROTOCOL_VERSION,
  type ServerMessage,
  type WelcomeMessage,
} from '@/shared/protocol';
import type { AircraftId } from '@/sim/types';
import type { HubSocket, RoomHub } from '@/server/roomHub';

type Handlers = {
  message: ((data: unknown, isBinary: boolean) => void)[];
  close: ((code: number) => void)[];
  error: ((error: Error) => void)[];
};

/** An in-memory stand-in for a `ws` socket, seen from the server side. */
export class FakeSocket implements HubSocket {
  readyState = 1;
  bufferedAmount = 0;
  /** Frames the server sent, in order. */
  readonly sent: string[] = [];
  /** How the server closed the socket, once it did. */
  closed: { code: number; reason: string } | null = null;
  private readonly handlers: Handlers = { message: [], close: [], error: [] };

  on(event: 'message', listener: (data: unknown, isBinary: boolean) => void): void;
  on(event: 'close', listener: (code: number) => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  on(event: keyof Handlers, listener: never): void {
    (this.handlers[event] as unknown[]).push(listener);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code = 1005, reason = ''): void {
    if (this.readyState !== 1) {
      return;
    }
    this.readyState = 3;
    this.closed = { code, reason };
    queueMicrotask(() => this.handlers.close.forEach((handler) => handler(code)));
  }

  terminate(): void {
    this.close(1006, 'terminated');
  }

  /** The client sends a frame. */
  receive(message: ClientMessage | string | Uint8Array, isBinary = false): void {
    const data = typeof message === 'string' || message instanceof Uint8Array ? message : encodeClient(message);
    this.handlers.message.forEach((handler) => handler(data, isBinary));
  }

  /** The network drops the connection: no closing handshake, the server just sees it gone. */
  drop(): void {
    if (this.readyState !== 1) {
      return;
    }
    this.readyState = 3;
    this.handlers.close.forEach((handler) => handler(1006));
  }

  /** Everything the server sent, decoded. Throws if the server ever sent an invalid frame. */
  messages(): ServerMessage[] {
    return this.sent.map((frame) => {
      const decoded = decodeServer(frame);
      if (!decoded.ok) {
        throw new Error(`server sent an invalid frame (${decoded.message}): ${frame}`);
      }
      return decoded.msg;
    });
  }

  of<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.messages().filter((message): message is Extract<ServerMessage, { type: T }> => message.type === type);
  }

  errors(): string[] {
    return this.of('error').map((message) => message.code);
  }

  clear(): void {
    this.sent.length = 0;
  }
}

/** Lets pending promise chains and channel deliveries run, without moving the clock. */
export async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

export interface Seated {
  socket: FakeSocket;
  welcome: WelcomeMessage;
  id: string;
}

export interface JoinSpec {
  nick?: string;
  aircraft?: AircraftId;
  room?: string;
  create?: { public: boolean };
  resume?: { playerId: string; secret: string; lastSeq: number };
  ip?: string;
}

/** Opens a socket on `hub` and says hello. Returns the socket whether or not it was welcomed. */
export async function connect(hub: RoomHub, spec: JoinSpec): Promise<FakeSocket> {
  const socket = new FakeSocket();
  hub.attach(socket, { ip: spec.ip ?? '203.0.113.7' });
  socket.receive({
    type: 'hello',
    version: PROTOCOL_VERSION,
    nick: spec.nick ?? 'Pilot',
    aircraft: spec.aircraft ?? 'c172s',
    ...(spec.room !== undefined ? { room: spec.room } : {}),
    ...(spec.create ? { create: spec.create } : {}),
    ...(spec.resume ? { resume: spec.resume } : {}),
  });
  await flush();
  return socket;
}

/** connect() that must be welcomed. */
export async function join(hub: RoomHub, spec: JoinSpec): Promise<Seated> {
  const socket = await connect(hub, spec);
  const welcome = socket.of('welcome')[0];
  if (!welcome) {
    throw new Error(`not welcomed: ${JSON.stringify(socket.messages())} closed=${JSON.stringify(socket.closed)}`);
  }
  return { socket, welcome, id: welcome.you };
}

export function state(overrides: Partial<import('@/shared/protocol').PlayerState> = {}): import('@/shared/protocol').PlayerState {
  return {
    lat: 47,
    lon: 8,
    alt: 1500,
    heading: 90,
    pitch: 2,
    roll: 0,
    vn: 0,
    ve: 60,
    vd: 0,
    aircraft: 'c172s',
    gear: 1,
    flaps: 0,
    throttle: 0.6,
    onGround: false,
    t: 0,
    ...overrides,
  };
}
