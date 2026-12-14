import { type ApiError, type CreateRoomResponse, CreateRoomRequestSchema, type ErrorCode, type RoomListResponse } from '@/shared/protocol';
import type { Backend } from './runtime';

/** A reply of the rooms HTTP API, independent of the HTTP server that sends it. */
export interface ApiReply {
  status: number;
  headers: Record<string, string>;
  body: RoomListResponse | CreateRoomResponse | ApiError;
}

/** Largest accepted request body, bytes. */
export const MAX_API_BODY_BYTES = 1024;

const BASE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  // Room lists and codes are live data; nothing here may be cached by browsers or the CDN.
  'Cache-Control': 'no-store',
};

function reply(status: number, body: ApiReply['body'], headers: Record<string, string> = {}): ApiReply {
  return { status, headers: { ...BASE_HEADERS, ...headers }, body };
}

export function apiError(status: number, code: ErrorCode, message: string, headers: Record<string, string> = {}): ApiReply {
  return reply(status, { error: { code, message } }, headers);
}

function unavailable(backend: Extract<Backend, { ok: false }>): ApiReply {
  return apiError(503, backend.code, backend.message);
}

const TOO_MANY = () => apiError(429, 'rate-limited', 'Too many requests. Try again in a minute.', { 'Retry-After': '60' });
const FAILED = () => apiError(503, 'server-error', 'The multiplayer service is temporarily unavailable.');

/** `GET /api/rooms`: public rooms with at least one player, newest first. */
export async function listRooms(backend: Backend, ip: string): Promise<ApiReply> {
  if (!backend.ok) {
    return unavailable(backend);
  }
  try {
    if (!(await backend.hub.rooms.allow('api', ip, backend.config.ipApiRequestsPerMinute))) {
      return TOO_MANY();
    }
    return reply(200, { rooms: await backend.hub.rooms.listPublic() });
  } catch (error) {
    console.error(`[open-skies] listing rooms failed: ${error instanceof Error ? error.message : String(error)}`);
    return FAILED();
  }
}

/** `POST /api/rooms` with `{ "public": boolean }` (optional): reserves a room code. */
export async function createRoom(backend: Backend, ip: string, rawBody: string): Promise<ApiReply> {
  if (!backend.ok) {
    return unavailable(backend);
  }
  if (rawBody.length > MAX_API_BODY_BYTES) {
    return apiError(413, 'bad-message', 'Request body too large.');
  }
  let json: unknown = {};
  if (rawBody.trim() !== '') {
    try {
      json = JSON.parse(rawBody);
    } catch {
      return apiError(400, 'bad-message', 'Request body is not valid JSON.');
    }
  }
  const parsed = CreateRoomRequestSchema.safeParse(json);
  if (!parsed.success) {
    return apiError(400, 'bad-message', 'Expected a JSON object like {"public": true}.');
  }
  try {
    if (!(await backend.hub.rooms.allow('create', ip, backend.config.ipRoomCreatesPerMinute))) {
      return TOO_MANY();
    }
    const isPublic = parsed.data.public ?? false;
    return reply(201, { code: await backend.hub.rooms.createRoom(isPublic), public: isPublic });
  } catch (error) {
    console.error(`[open-skies] creating a room failed: ${error instanceof Error ? error.message : String(error)}`);
    return FAILED();
  }
}
