import {
  ApiErrorSchema,
  type CreateRoomResponse,
  CreateRoomResponseSchema,
  type ErrorCode,
  type PublicRoom,
  RoomListResponseSchema,
} from '@/shared/protocol';

/** A failed call of the rooms API, with the protocol's stable code. */
export class RoomsApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'RoomsApiError';
  }
}

async function failure(response: Response): Promise<RoomsApiError> {
  try {
    const parsed = ApiErrorSchema.safeParse(await response.json());
    if (parsed.success) {
      return new RoomsApiError(parsed.data.error.code, parsed.data.error.message, response.status);
    }
  } catch {
    // Not JSON: fall through to the generic error.
  }
  return new RoomsApiError('server-error', `The rooms service answered ${response.status}.`, response.status);
}

/**
 * Public rooms that currently have players, newest first.
 * `baseUrl` is '' for the page's own origin. Rejects with RoomsApiError.
 */
export async function fetchPublicRooms(baseUrl = '', signal?: AbortSignal): Promise<PublicRoom[]> {
  const response = await fetch(`${baseUrl}/api/rooms`, { cache: 'no-store', signal });
  if (!response.ok) {
    throw await failure(response);
  }
  const parsed = RoomListResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new RoomsApiError('server-error', 'The rooms service sent an unreadable answer.', response.status);
  }
  return parsed.data.rooms;
}

/**
 * Reserves a room code without joining (for a share link shown before the flight starts).
 * NetClient.connect({ create }) creates and joins in one step and does not need this.
 */
export async function createRoom(isPublic: boolean, baseUrl = '', signal?: AbortSignal): Promise<CreateRoomResponse> {
  const response = await fetch(`${baseUrl}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ public: isPublic }),
    cache: 'no-store',
    signal,
  });
  if (!response.ok) {
    throw await failure(response);
  }
  const parsed = CreateRoomResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new RoomsApiError('server-error', 'The rooms service sent an unreadable answer.', response.status);
  }
  return parsed.data;
}
