import {
  CHAT_MAX_LENGTH,
  GOTO_LABEL_MAX_LENGTH,
  NICK_MAX_LENGTH,
  NICK_MIN_LENGTH,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from './limits';

function isStripped(code: number): boolean {
  return (
    // C0 controls except the whitespace handled below, DEL and C1 controls.
    code < 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    // Soft hyphen, zero-width characters, bidirectional marks / embeddings / isolates, word
    // joiner and invisible operators, byte-order mark, interlinear annotations: invisible, and
    // usable to impersonate another player's name or to reorder text.
    code === 0xad ||
    code === 0x61c ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x206f) ||
    code === 0xfeff ||
    (code >= 0xfff9 && code <= 0xfffb) ||
    // Unpaired surrogates (code points in the surrogate range only appear when unpaired).
    (code >= 0xd800 && code <= 0xdfff)
  );
}

function isWhitespace(code: number): boolean {
  return (
    code === 0x20 ||
    (code >= 0x09 && code <= 0x0d) ||
    code === 0x85 ||
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000
  );
}

/**
 * Removes control and invisible formatting characters, turns every run of whitespace into one
 * space and trims the ends. Returns the cleaned text and its length in code points.
 */
export function sanitizeText(input: string): { text: string; length: number } {
  let text = '';
  let length = 0;
  let pendingSpace = false;
  for (const char of input) {
    const code = char.codePointAt(0) as number;
    if (isWhitespace(code)) {
      pendingSpace = length > 0;
      continue;
    }
    if (isStripped(code)) {
      continue;
    }
    if (pendingSpace) {
      text += ' ';
      length += 1;
      pendingSpace = false;
    }
    text += char;
    length += 1;
  }
  return { text, length };
}

/** A usable nickname, or null when nothing is left after sanitising or it is too long. */
export function sanitizeNick(input: string): string | null {
  const { text, length } = sanitizeText(input);
  return length >= NICK_MIN_LENGTH && length <= NICK_MAX_LENGTH ? text : null;
}

/** Sanitised chat text, or null when it is empty or longer than CHAT_MAX_LENGTH. */
export function sanitizeChat(input: string): string | null {
  const { text, length } = sanitizeText(input);
  return length >= 1 && length <= CHAT_MAX_LENGTH ? text : null;
}

/** Sanitised destination label (may be empty), or null when longer than GOTO_LABEL_MAX_LENGTH. */
export function sanitizeLabel(input: string): string | null {
  const { text, length } = sanitizeText(input);
  return length <= GOTO_LABEL_MAX_LENGTH ? text : null;
}

const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export function isRoomCode(value: unknown): value is string {
  return typeof value === 'string' && ROOM_CODE_PATTERN.test(value);
}

/**
 * Turns what a player typed or pasted ("abc-def", " abcdef ", a share link) into a room code,
 * or null when it is not one.
 */
export function parseRoomCode(input: string): string | null {
  let text = input.trim();
  const fromLink = /[?&#]room=([^&#\s]+)/i.exec(text);
  if (fromLink) {
    text = fromLink[1];
  }
  const code = text.replace(/[\s-]/g, '').toUpperCase();
  return isRoomCode(code) ? code : null;
}

/** Builds a room code from random bytes (one byte per character; 32 symbols, so no modulo bias). */
export function roomCodeFromBytes(bytes: Uint8Array): string {
  if (bytes.length < ROOM_CODE_LENGTH) {
    throw new RangeError(`room code needs ${ROOM_CODE_LENGTH} random bytes`);
  }
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[bytes[i] & 31];
  }
  return code;
}

/** The link a player shares to invite friends: the game page with `?room=CODE`. */
export function roomShareUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/?room=${code}`;
}
