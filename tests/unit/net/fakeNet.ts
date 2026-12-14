import type { NetClientOptions, SocketLike } from '@/engine/net/netClient';
import type { HubSocket, RoomHub } from '@/server/roomHub';
import {
  type ClientMessage,
  decodeClient,
  encodeServer,
  type ServerMessage,
} from '@/shared/protocol';

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 3;

type ServerHandlers = {
  message: ((data: unknown, isBinary: boolean) => void)[];
  close: ((code: number) => void)[];
  error: ((error: Error) => void)[];
};

/** The browser side of a Pipe, as NetClient sees it. */
class ClientEnd implements SocketLike {
  readonly bufferedAmount = 0;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;

  constructor(private readonly pipe: Pipe) {}

  get readyState(): number {
    return this.pipe.state;
  }

  send(data: string): void {
    if (this.pipe.state !== OPEN) {
      throw new Error('send on a socket that is not open');
    }
    queueMicrotask(() => this.pipe.toServer(data));
  }

  close(code = 1005, reason = ''): void {
    this.pipe.shut(code, reason);
  }
}

/** The server side of a Pipe, as RoomHub sees it (`ws` shape). */
class ServerEnd implements HubSocket {
  readonly bufferedAmount = 0;

  constructor(private readonly pipe: Pipe) {}

  get readyState(): number {
    return this.pipe.state;
  }

  send(data: string): void {
    if (this.pipe.state === OPEN) {
      queueMicrotask(() => this.pipe.toClient(data));
    }
  }

  close(code = 1005, reason = ''): void {
    this.pipe.shut(code, reason);
  }

  terminate(): void {
    this.pipe.shut(1006, '');
  }

  on(event: 'message', listener: (data: unknown, isBinary: boolean) => void): void;
  on(event: 'close', listener: (code: number) => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  on(event: keyof ServerHandlers, listener: never): void {
    (this.pipe.handlers[event] as unknown[]).push(listener);
  }
}

/**
 * An in-memory WebSocket connection: the client end is what NetClient sees (browser API shape),
 * the server end is what RoomHub sees (`ws` shape). Frames travel in order, each in its own
 * microtask, like events off a real network.
 */
export class Pipe {
  state = CONNECTING;
  readonly handlers: ServerHandlers = { message: [], close: [], error: [] };
  readonly client = new ClientEnd(this);
  readonly server = new ServerEnd(this);

  /** Completes the handshake: the client sees the socket open. */
  open(): void {
    this.state = OPEN;
    this.client.onopen?.({});
  }

  /** Never connects: the client sees an abnormal close, as for an unreachable host. */
  fail(): void {
    this.shut(1006, '');
  }

  /** Frames already on their way when either side closes are still delivered, before the close. */
  toServer(data: string): void {
    this.handlers.message.forEach((handler) => handler(data, false));
  }

  toClient(data: string): void {
    this.client.onmessage?.({ data });
  }

  shut(code: number, reason: string): void {
    if (this.state === CLOSED) {
      return;
    }
    this.state = CLOSED;
    queueMicrotask(() => {
      this.handlers.close.forEach((handler) => handler(code));
      this.client.onclose?.({ code, reason });
    });
  }
}

/**
 * Connects NetClients to in-process RoomHubs: the URL names the hub. Counts the sockets opened.
 */
export class HubNetwork {
  readonly pipes: { url: string; pipe: Pipe }[] = [];
  /** URLs that refuse connections (the host is down). */
  readonly down = new Set<string>();

  constructor(private readonly hubs: Record<string, RoomHub>) {}

  createSocket = (url: string): SocketLike => {
    const pipe = new Pipe();
    this.pipes.push({ url, pipe });
    queueMicrotask(() => {
      const hub = this.hubs[url];
      if (!hub || this.down.has(url)) {
        pipe.fail();
        return;
      }
      hub.attach(pipe.server, { ip: '198.51.100.20' });
      pipe.open();
    });
    return pipe.client;
  };

  /** Options for a NetClient on this network, on the fake clock, with fixed jitter. */
  clientOptions(extra: NetClientOptions = {}): NetClientOptions {
    return {
      createSocket: this.createSocket,
      monotonicNow: () => Date.now(),
      random: () => 0.5,
      ...extra,
    };
  }
}

/**
 * A server the test scripts by hand: records what the client sends and lets the test answer.
 */
export class ScriptedServer {
  readonly connections: ScriptedConnection[] = [];
  /** What happens to the next connection attempts: 'open' (default) or 'fail'. */
  behaviour: 'open' | 'fail' = 'open';
  /** Called for each frame a client sends, after it is recorded. */
  onMessage: ((connection: ScriptedConnection, message: ClientMessage) => void) | null = null;

  createSocket = (): SocketLike => {
    const pipe = new Pipe();
    const connection = new ScriptedConnection(pipe, this);
    this.connections.push(connection);
    const behaviour = this.behaviour;
    queueMicrotask(() => (behaviour === 'open' ? connection.accept() : pipe.fail()));
    return pipe.client;
  };

  get last(): ScriptedConnection {
    const connection = this.connections[this.connections.length - 1];
    if (!connection) {
      throw new Error('no connection yet');
    }
    return connection;
  }
}

export class ScriptedConnection {
  readonly received: ClientMessage[] = [];

  constructor(
    readonly pipe: Pipe,
    private readonly owner: ScriptedServer,
  ) {}

  accept(): void {
    this.pipe.server.on('message', (data: unknown) => {
      const decoded = decodeClient(data as string);
      if (!decoded.ok) {
        throw new Error(`client sent an invalid frame: ${decoded.message}`);
      }
      this.received.push(decoded.msg);
      this.owner.onMessage?.(this, decoded.msg);
    });
    this.pipe.open();
  }

  send(message: ServerMessage): void {
    this.pipe.server.send(encodeServer(message));
  }

  /** The connection dies without a closing handshake. */
  drop(): void {
    this.pipe.server.terminate();
  }

  of<T extends ClientMessage['type']>(type: T): Extract<ClientMessage, { type: T }>[] {
    return this.received.filter((message): message is Extract<ClientMessage, { type: T }> => message.type === type);
  }
}
