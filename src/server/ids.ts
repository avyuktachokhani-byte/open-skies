import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ROOM_CODE_LENGTH, roomCodeFromBytes } from '@/shared/protocol';

/** All identifiers and secrets come from the OS CSPRNG; nothing a client sends is ever used as an id. */

/** 48 random bits as 8 base64url characters; unique within a room (checked when seating). */
export function randomPlayerId(): string {
  return randomBytes(6).toString('base64url');
}

/** 192 random bits as 32 base64url characters. */
export function randomSecret(): string {
  return randomBytes(24).toString('base64url');
}

/** Only this hash of a seat secret is stored. */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('base64url');
}

export function secretMatches(secret: string, storedHash: string): boolean {
  const a = Buffer.from(hashSecret(secret), 'utf8');
  const b = Buffer.from(storedHash, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function randomRoomCode(): string {
  return roomCodeFromBytes(randomBytes(ROOM_CODE_LENGTH));
}

/** Identifies one server process (one Vercel Function instance) for its lifetime. */
export function randomInstanceId(): string {
  return randomBytes(9).toString('base64url');
}

/** Identifies one accepted socket. */
export function randomConnectionId(): string {
  return randomBytes(9).toString('base64url');
}
