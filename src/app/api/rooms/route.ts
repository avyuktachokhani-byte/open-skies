import { connection } from 'next/server';
import { clientIp } from '@/server/clientIp';
import { type ApiReply, apiError, createRoom, listRooms, MAX_API_BODY_BYTES } from '@/server/roomsApi';
import { devServerHttpBase, getBackend } from '@/server/runtime';

/**
 * Rooms HTTP API.
 *   GET  /api/rooms                      → { rooms: [{ code, players, maxPlayers, createdAt }] }  (public rooms)
 *   POST /api/rooms  { "public": bool }  → 201 { code, public }
 * Errors: { error: { code, message } } with the protocol's stable codes
 * (`no-redis` 503, `rate-limited` 429, `bad-message` 400/413, `server-error` 503).
 * Never cached.
 */

function respond(reply: ApiReply): Response {
  return Response.json(reply.body, { status: reply.status, headers: reply.headers });
}

function ipOf(request: Request): string {
  return clientIp({ header: (name) => request.headers.get(name), trustProxy: Boolean(process.env.VERCEL) });
}

/**
 * Local development without Redis: rooms live in the memory of the standalone WebSocket server,
 * so the request is passed on to it (it serves the same API). Null when not applicable.
 */
async function forwardToDevServer(method: 'GET' | 'POST', body?: string): Promise<Response | null> {
  const base = devServerHttpBase();
  if (!base) {
    return null;
  }
  try {
    const upstream = await fetch(`${base}/api/rooms`, {
      method,
      body,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(5_000),
    });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  } catch {
    return respond(
      apiError(
        503,
        'server-error',
        `The development WebSocket server at ${base} is not reachable. Start it with: npx tsx scripts/dev-ws-server.ts`,
      ),
    );
  }
}

export async function GET(request: Request): Promise<Response> {
  await connection();
  return (await forwardToDevServer('GET')) ?? respond(await listRooms(getBackend(), ipOf(request)));
}

export async function POST(request: Request): Promise<Response> {
  await connection();
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_API_BODY_BYTES) {
    return respond(apiError(413, 'bad-message', 'Request body too large.'));
  }
  const body = await request.text();
  if (body.length > MAX_API_BODY_BYTES) {
    return respond(apiError(413, 'bad-message', 'Request body too large.'));
  }
  return (await forwardToDevServer('POST', body)) ?? respond(await createRoom(getBackend(), ipOf(request), body));
}
