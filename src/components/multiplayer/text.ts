/**
 * What the multiplayer UI says. Pure (unit-tested in tests/unit/multiplayer/text.test.ts).
 */
import type { PublicRoom } from '@/shared/protocol';
import { CHAT_MAX_LENGTH, MAX_PLAYERS, parseRoomCode, sanitizeText } from '@/shared/protocol';
import type { ConnectionProblem, MultiplayerFailure } from '@/state/multiplayerStore';

/** The sentence shown when a room session could not start or ended with an error. */
export function failureText(failure: MultiplayerFailure): string {
  const room = failure.roomCode !== undefined ? ` ${failure.roomCode}` : '';
  switch (failure.code) {
    case 'room-full':
      return `Room${room} is full: it already has ${MAX_PLAYERS} players.`;
    case 'room-not-found':
      return failure.roomCode !== undefined
        ? `There is no room ${failure.roomCode}. Check the code, or ask for a new link: empty rooms close after a minute.`
        : 'That room does not exist any more.';
    case 'no-redis':
      return "Multiplayer isn't available on this server.";
    case 'version-mismatch':
      return 'This copy of the game is out of date for the room. Reload the page to update it.';
    case 'nick-invalid':
      return 'The server did not accept that nickname. Use 1 to 20 letters, digits or symbols.';
    case 'rate-limited':
      return 'Too many attempts from this connection. Wait a minute and try again.';
    case 'unreachable':
      return 'The multiplayer server cannot be reached. Check your connection and try again.';
    case 'server-closing':
    case 'server-error':
      return 'The multiplayer server had a problem. Try again in a moment.';
    case 'bad-message':
    case 'not-host':
      return 'The multiplayer server refused the request. Try again.';
  }
}

/** The banner text for a connection that has been down for more than two seconds. */
export function connectionProblemText(problem: ConnectionProblem): string {
  return problem === 'unreachable'
    ? 'Cannot reach the multiplayer server. Still trying…'
    : 'Connection to the room lost. Reconnecting…';
}

/** The share link's room code typed or pasted by the player, or null when it is not one. */
export function roomCodeFromInput(input: string): string | null {
  return parseRoomCode(input);
}

/** Room code from the page's query string (`?room=CODE`), or null. */
export function inviteFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get('room');
  return value === null ? null : parseRoomCode(value);
}

/** Chat input: the text that would be sent (null when nothing would) and the counter shown. */
export function chatDraft(input: string): { text: string | null; length: number; tooLong: boolean; counter: string } {
  const { text, length } = sanitizeText(input);
  const tooLong = length > CHAT_MAX_LENGTH;
  return {
    text: length > 0 && !tooLong ? text : null,
    length,
    tooLong,
    counter: `${length}/${CHAT_MAX_LENGTH}`,
  };
}

/** "3 of 16 players", "1 of 16 players". */
export function playerCountText(players: number): string {
  return `${players} of ${MAX_PLAYERS} players`;
}

/** How long ago a room was created, roughly: "just now", "5 min ago", "2 h ago". */
export function ageText(createdAt: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - createdAt) / 60_000);
  if (minutes < 1) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  return `${Math.floor(minutes / 60)} h ago`;
}

/** One line for a public room in the list. */
export function publicRoomText(room: PublicRoom, now: number): string {
  return `${playerCountText(room.players)} · opened ${ageText(room.createdAt, now)}`;
}

/** "12:05" in the player's local time, for chat lines. */
export function chatTime(ts: number): string {
  const date = new Date(ts);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
