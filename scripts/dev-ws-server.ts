/**
 * Standalone WebSocket server for local development and tests.
 *
 * `next dev` cannot upgrade WebSocket connections (per the Vercel docs only the Vercel runtime
 * and `vercel dev` can), so this script serves the very same RoomHub over plain `ws`:
 *
 *   npx tsx scripts/dev-ws-server.ts                 # ws://127.0.0.1:3101
 *   NEXT_PUBLIC_WS_URL=ws://localhost:3101 npm run dev
 *
 * (`node --import tsx scripts/dev-ws-server.ts` runs it as a single process, which is easier to
 * stop by PID from scripts; the integration tests start it that way.)
 *
 * Environment:
 *   OPEN_SKIES_WS_PORT (or PORT)   port, default 3101
 *   OPEN_SKIES_WS_HOST             bind address, default 127.0.0.1
 *   REDIS_URL / KV_URL             share rooms through Redis (several servers, or with `next dev`);
 *                                  without it rooms live in this process's memory
 *   OPEN_SKIES_TRUST_PROXY=1       read client addresses from x-forwarded-for (behind a reverse proxy)
 *   OPEN_SKIES_TEST_HOOKS=1        enable POST /__test/terminate?player=<id> (fault injection for tests)
 *   plus the tuning variables documented in src/server/config.ts
 *
 * HTTP on the same port:
 *   GET  /healthz     → { ok, instanceId, store, connections, rooms }
 *   GET  /api/rooms   → same API as the Next route (which forwards here when no Redis is configured)
 *   POST /api/rooms
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { WebSocketServer } from 'ws';
import { MAX_CLIENT_MESSAGE_BYTES } from '@/shared/protocol';
import { clientIp } from '@/server/clientIp';
import { refuseSocket } from '@/server/roomHub';
import { type ApiReply, apiError, createRoom, listRooms, MAX_API_BODY_BYTES } from '@/server/roomsApi';
import { createBackend } from '@/server/runtime';

const port = Number(process.env.OPEN_SKIES_WS_PORT ?? process.env.PORT ?? 3101);
const host = process.env.OPEN_SKIES_WS_HOST ?? '127.0.0.1';
const trustProxy = process.env.OPEN_SKIES_TRUST_PROXY === '1';
const testHooks = process.env.OPEN_SKIES_TEST_HOOKS === '1';

if (!Number.isInteger(port) || port < 0 || port > 65535) {
  process.stderr.write(`dev-ws-server: invalid port ${String(process.env.OPEN_SKIES_WS_PORT ?? process.env.PORT)}\n`);
  process.exit(2);
}

const backend = createBackend();

function ipOf(request: IncomingMessage): string {
  return clientIp({
    header: (name) => {
      const value = request.headers[name];
      return Array.isArray(value) ? value.join(',') : value;
    },
    remoteAddress: request.socket.remoteAddress,
    trustProxy,
  });
}

// The page is served by `next dev` on another port, so the browser needs CORS to call this API.
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function sendJson(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...CORS_HEADERS,
    ...headers,
  });
  response.end(JSON.stringify(body));
}

function sendReply(response: ServerResponse, reply: ApiReply): void {
  sendJson(response, reply.status, reply.body, reply.headers);
}

function readBody(request: IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_API_BODY_BYTES) {
        chunks.push(chunk);
      }
    });
    request.on('end', () => resolve(size > MAX_API_BODY_BYTES ? null : Buffer.concat(chunks).toString('utf8')));
    request.on('error', () => resolve(null));
  });
}

async function handleHttp(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const method = request.method ?? 'GET';
  if (method === 'OPTIONS') {
    response.writeHead(204, CORS_HEADERS);
    response.end();
    return;
  }
  if (url.pathname === '/healthz' && method === 'GET') {
    sendJson(response, 200, backend.ok ? { ok: true, ...backend.hub.stats() } : { ok: false, code: backend.code });
    return;
  }
  if (url.pathname === '/api/rooms' && method === 'GET') {
    sendReply(response, await listRooms(backend, ipOf(request)));
    return;
  }
  if (url.pathname === '/api/rooms' && method === 'POST') {
    const body = await readBody(request);
    sendReply(
      response,
      body === null
        ? apiError(413, 'bad-message', 'Request body too large.')
        : await createRoom(backend, ipOf(request), body),
    );
    return;
  }
  if (testHooks && backend.ok && url.pathname === '/__test/terminate' && method === 'POST') {
    sendJson(response, 200, { terminated: backend.hub.terminatePlayer(url.searchParams.get('player') ?? '') });
    return;
  }
  if (url.pathname === '/api/ws' || url.pathname === '/') {
    sendReply(response, apiError(426, 'bad-message', 'This endpoint speaks WebSocket only.', { Upgrade: 'websocket' }));
    return;
  }
  sendReply(response, apiError(404, 'bad-message', 'Not found.'));
}

const server = createServer((request, response) => {
  handleHttp(request, response).catch((error: unknown) => {
    process.stderr.write(`dev-ws-server: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    if (!response.headersSent) {
      sendReply(response, apiError(500, 'server-error', 'Internal error.'));
    } else {
      response.end();
    }
  });
});

// Same frame limit as the Vercel route passes to upgradeWebSocket(): larger frames close with 1009.
const sockets = new WebSocketServer({ server, maxPayload: MAX_CLIENT_MESSAGE_BYTES });
sockets.on('connection', (socket, request) => {
  if (backend.ok) {
    backend.hub.attach(socket, { ip: ipOf(request), acceptedAt: Date.now() });
  } else {
    refuseSocket(socket, backend.code, backend.message);
  }
});

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) {
    return;
  }
  stopping = true;
  server.close();
  if (backend.ok) {
    await backend.hub.shutdown();
    await backend.store.close();
  }
  for (const client of sockets.clients) {
    client.terminate();
  }
  process.exit(0);
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());

server.listen(port, host, () => {
  const address = server.address();
  const bound = typeof address === 'object' && address ? address.port : port;
  const store = backend.ok ? backend.store.kind : `unavailable (${backend.code})`;
  process.stdout.write(`dev-ws-server listening on ws://${host}:${bound} (store: ${store})\n`);
});
