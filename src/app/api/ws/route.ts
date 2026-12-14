import { connection } from 'next/server';
import { getDeadline, upgradeWebSocket } from '@vercel/functions';
import { MAX_CLIENT_MESSAGE_BYTES } from '@/shared/protocol';
import { clientIp } from '@/server/clientIp';
import { refuseSocket } from '@/server/roomHub';
import { apiError } from '@/server/roomsApi';
import { getBackend } from '@/server/runtime';

/**
 * Multiplayer WebSocket endpoint, per vercel.com/docs/functions/websockets: `connection()` keeps
 * the handler out of prerendering (Cache Components), `upgradeWebSocket()` turns the request
 * into a socket that stays pinned to this Function instance.
 *
 * Connections end when the Function reaches its maximum duration (300 s, the Hobby maximum).
 * The room hub therefore sends `migrate` 30 s before and closes the socket itself at 295 s (or
 * 5 s before the invocation deadline the platform reports, if that is earlier); clients
 * reconnect and resume their seat, on whichever instance they land.
 */
export const maxDuration = 300;

function respond(reply: ReturnType<typeof apiError>): Response {
  return Response.json(reply.body, { status: reply.status, headers: reply.headers });
}

export async function GET(request: Request): Promise<Response> {
  await connection();
  const acceptedAt = Date.now();
  // Read in the request's own context; undefined where the runtime does not say.
  const deadlineAt = getDeadline()?.getTime();
  const backend = getBackend();

  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
    // A plain HTTP request (a health check, a curious browser): answer in HTTP.
    return backend.ok
      ? respond(apiError(426, 'bad-message', 'This endpoint speaks WebSocket only.', { Upgrade: 'websocket' }))
      : respond(apiError(503, backend.code, backend.message));
  }

  // On Vercel the platform sets the forwarding headers itself; elsewhere they are not trusted.
  const ip = clientIp({ header: (name) => request.headers.get(name), trustProxy: Boolean(process.env.VERCEL) });
  try {
    return await upgradeWebSocket(
      (socket) => {
        if (backend.ok) {
          backend.hub.attach(socket, { ip, acceptedAt, deadlineAt });
        } else {
          // A browser cannot read the body of a failed upgrade, so the reason travels in a frame.
          refuseSocket(socket, backend.code, backend.message);
        }
      },
      { maxPayload: MAX_CLIENT_MESSAGE_BYTES },
    );
  } catch (error) {
    // `next dev` / `next start` have no upgrade support; only the Vercel runtime and `vercel dev` do.
    console.error(`[open-skies] WebSocket upgrade failed: ${error instanceof Error ? error.message : String(error)}`);
    return respond(
      apiError(
        501,
        'server-error',
        'WebSocket upgrades are not available in this runtime. Locally, run the standalone server ' +
          '(scripts/dev-ws-server.ts) and set NEXT_PUBLIC_WS_URL, or use `vercel dev`.',
      ),
    );
  }
}
