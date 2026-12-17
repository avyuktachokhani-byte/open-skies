/**
 * Hard limits of the Open Skies multiplayer protocol. Pure constants shared by the browser
 * client and the room server, so both sides reject the same things.
 */

/** Bumped on any wire-incompatible change; a client with another version is refused. */
export const PROTOCOL_VERSION = 2;

/** Seats per room. */
export const MAX_PLAYERS = 16;

/** Nickname length in Unicode code points, measured after sanitising. */
export const NICK_MIN_LENGTH = 1;
export const NICK_MAX_LENGTH = 20;

/** Chat text length in Unicode code points, measured after sanitising. */
export const CHAT_MAX_LENGTH = 200;

/** "Everyone go to…" label length in Unicode code points, measured after sanitising. */
export const GOTO_LABEL_MAX_LENGTH = 80;

/** Largest client → server frame, in bytes (also the WebSocket `maxPayload` of the server). */
export const MAX_CLIENT_MESSAGE_BYTES = 2048;

/** Largest server → client frame the client will parse, in bytes. */
export const MAX_SERVER_MESSAGE_BYTES = 64 * 1024;

/** Room codes: 6 characters from an alphabet without the look-alikes I, O, 0 and 1. */
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** How often a client sends its own state, and the most often the server relays states. */
export const STATE_HZ = 15;

/** Player state ranges (see PlayerState). */
export const ALT_MIN_M = -500;
export const ALT_MAX_M = 30_000;
/**
 * Highest speed a player state may carry, m/s TAS (protocol 2; was 400 in protocol 1): the
 * fastest fighter, Mach 2.35 at 11 km (about 694 m/s), plus a 150 m/s jet stream and margin.
 */
export const SPEED_MAX_MS = 900;
/** Client simulation timestamps are milliseconds on any monotonic clock, below this bound. */
export const SIM_TIME_MAX_MS = 1e13;

/** Most chat / goto events replayed to a client that resumes its seat after a gap. */
export const EVENT_BACKLOG_MAX = 30;

/** Unacknowledged chat messages a client may hold while the connection is down. */
export const CHAT_QUEUE_MAX = 20;

/** Stable error codes carried by the `error` message and by the HTTP API. */
export const ERROR_CODES = [
  'room-full',
  'room-not-found',
  'bad-message',
  'rate-limited',
  'version-mismatch',
  'no-redis',
  'nick-invalid',
  'not-host',
  'server-closing',
  'server-error',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * WebSocket close codes used by the server. 1000–1011 keep their RFC 6455 meaning; 4000+ are
 * application codes.
 */
export const CloseCode = {
  /** Clean end: the client left, or the connection reached its deadline. */
  Normal: 1000,
  /** The server process is shutting down; reconnect elsewhere. */
  GoingAway: 1001,
  /** Flooding or repeated invalid messages. */
  PolicyViolation: 1008,
  /** A frame larger than MAX_CLIENT_MESSAGE_BYTES. */
  MessageTooBig: 1009,
  /** The server failed while handling the connection; reconnecting is safe. */
  InternalError: 1011,
  /** The seat was resumed on a newer connection. */
  Superseded: 4001,
  /** Nothing received for too long, or no hello in time. */
  Idle: 4002,
  /** The hello was refused; an `error` message sent just before says why. */
  Rejected: 4003,
} as const;
export type CloseCodeValue = (typeof CloseCode)[keyof typeof CloseCode];
