import { z } from 'zod';
import { ERROR_CODES, MAX_PLAYERS } from './limits';
import { isRoomCode } from './sanitize';

/** Shapes of the rooms HTTP API (`/api/rooms`), shared by the routes and the browser client. */

const roomCode = z.string().refine(isRoomCode, { message: 'not a room code' });

export const PublicRoomSchema = z.object({
  code: roomCode,
  /** Players currently seated. */
  players: z.number().int().min(0).max(MAX_PLAYERS),
  maxPlayers: z.number().int().min(1),
  /** Server clock when the room was created, ms since the Unix epoch. */
  createdAt: z.number(),
});
export type PublicRoom = z.infer<typeof PublicRoomSchema>;

/** `GET /api/rooms` */
export const RoomListResponseSchema = z.object({ rooms: z.array(PublicRoomSchema) });
export type RoomListResponse = z.infer<typeof RoomListResponseSchema>;

/** `POST /api/rooms` request body. */
export const CreateRoomRequestSchema = z.strictObject({ public: z.boolean().optional() });
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

/** `POST /api/rooms` response. */
export const CreateRoomResponseSchema = z.object({ code: roomCode, public: z.boolean() });
export type CreateRoomResponse = z.infer<typeof CreateRoomResponseSchema>;

/** Any non-2xx answer of the API. */
export const ApiErrorSchema = z.object({
  error: z.object({ code: z.enum(ERROR_CODES), message: z.string() }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
