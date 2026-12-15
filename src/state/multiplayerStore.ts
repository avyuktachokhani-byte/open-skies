/**
 * Multiplayer state for the UI: the nickname (persisted), the room session, the player list,
 * chat, unread count, transient notices and the in-flight panel. The engine's multiplayer
 * system (src/engine/net/MultiplayerSystem.ts) writes the session fields from the NetClient's
 * events; React reads them with `useMultiplayerStore` and calls `engine.multiplayer` to act.
 * Per-frame values (where the other aircraft are, how far away) are not kept here: read them
 * from `engine.multiplayer.remotePlayers()` in a throttled hook.
 *
 * SSR-safe like settingsStore: it starts from the defaults and `hydrateMultiplayer()` loads the
 * saved nickname after mount. Storage access is guarded (it can be missing, blocked or full).
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { type ErrorCode, NICK_MAX_LENGTH, sanitizeNick } from '@/shared/protocol';
import type { AircraftId } from '@/sim/types';

export const MULTIPLAYER_STORAGE_KEY = 'open-skies.multiplayer';
/** Chat lines kept (oldest dropped first). */
export const CHAT_HISTORY_MAX = 100;
/** Notices shown at once (oldest dropped first). */
export const NOTICES_MAX = 3;

/**
 * Where the player stands:
 *  - solo        no room (never joined, left, or a session ended and the message was dismissed)
 *  - connecting  joining or creating a room; not seated yet (includes retrying an unreachable server)
 *  - online      seated in a room. Short reconnects stay `online`: see `connectionProblem`.
 *  - failed      the last attempt or session ended with an error (`failure` says which)
 */
export type MultiplayerPhase = 'solo' | 'connecting' | 'online' | 'failed';

/** Why a session ended or could not start. */
export type MultiplayerFailureCode = ErrorCode | 'unreachable';

export interface MultiplayerFailure {
  code: MultiplayerFailureCode;
  /** The server's own words, when it sent any (the UI shows its own text for known codes). */
  serverMessage?: string;
  /** The room code the player tried, when known. */
  roomCode?: string;
}

export interface RoomInfo {
  code: string;
  isPublic: boolean;
  hostId: string;
  /** This player's id. */
  you: string;
  isHost: boolean;
}

export interface RosterEntry {
  id: string;
  nick: string;
  aircraft: AircraftId;
  isHost: boolean;
  isYou: boolean;
}

export interface ChatLine {
  /** Unique within the session: `c<seq>` for chat, `s<n>` for system lines. */
  key: string;
  kind: 'chat' | 'system';
  /** Sender's id and nickname (chat lines). */
  fromId?: string;
  nick?: string;
  text: string;
  /** Server time for chat lines, local time for system lines, ms since the epoch. */
  ts: number;
  /** Written by this player. */
  mine: boolean;
}

export interface Notice {
  id: number;
  text: string;
  tone: 'info' | 'warn';
}

/** A "go to" from the host, kept until the UI has acted on it (by seq). */
export interface GotoRequest {
  seq: number;
  fromId: string;
  nick: string;
  latDeg: number;
  lonDeg: number;
  label: string;
}

export type PanelTab = 'players' | 'chat';

/** What the long-reconnect banner says: the session dropped, or the server cannot be reached. */
export type ConnectionProblem = 'connection-lost' | 'unreachable';

export interface MultiplayerState {
  /** The nickname to join with (saved). May be invalid while the player is typing it. */
  nickname: string;
  phase: MultiplayerPhase;
  failure: MultiplayerFailure | null;
  /**
   * Shown to the player only when the connection has been down for a while (see
   * RECONNECT_NOTICE_MS in the multiplayer system); null otherwise, including during the short
   * reconnects that happen when the server moves the connection.
   */
  connectionProblem: ConnectionProblem | null;
  /** Counts attempts to join or create with an unusable nickname (the field then shows why). */
  nicknameNudge: number;
  room: RoomInfo | null;
  players: readonly RosterEntry[];
  chat: readonly ChatLine[];
  /** Chat messages from others not seen yet (the chat tab was not open). */
  unread: number;
  panelOpen: boolean;
  panelTab: PanelTab;
  notices: readonly Notice[];
  lastGoto: GotoRequest | null;
  /** Room code from a share link (`/?room=CODE`), to prefill the join flow. */
  invite: string | null;
}

export const INITIAL_MULTIPLAYER_STATE: MultiplayerState = {
  nickname: '',
  phase: 'solo',
  failure: null,
  connectionProblem: null,
  nicknameNudge: 0,
  room: null,
  players: [],
  chat: [],
  unread: 0,
  panelOpen: false,
  panelTab: 'players',
  notices: [],
  lastGoto: null,
  invite: null,
};

export const multiplayerStore = createStore<MultiplayerState>()(() => INITIAL_MULTIPLAYER_STATE);

/** React hook: `const phase = useMultiplayerStore((s) => s.phase)`. */
export function useMultiplayerStore<T>(selector: (state: MultiplayerState) => T): T {
  return useStore(multiplayerStore, selector);
}

/* ------------------------------------------------------------------------------------------ *
 * Nickname
 * ------------------------------------------------------------------------------------------ */

/**
 * What is wrong with a nickname, in the player's terms, or null when the server will accept it
 * (the same rule: 1–20 visible characters after removing control and invisible characters and
 * collapsing spaces).
 */
export function nicknameProblem(input: string): string | null {
  if (sanitizeNick(input) !== null) {
    return null;
  }
  return input.trim() === '' || sanitizeNick(`${input}x`) !== null
    ? 'Choose a nickname so others know who you are.'
    : `A nickname can be at most ${NICK_MAX_LENGTH} characters.`;
}

function readSavedNickname(): string | null {
  try {
    const raw = window.localStorage.getItem(MULTIPLAYER_STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && 'nickname' in parsed && typeof parsed.nickname === 'string') {
      return parsed.nickname.slice(0, 64);
    }
  } catch {
    // Unreadable or blocked storage: start without a saved nickname.
  }
  return null;
}

/** Loads the saved nickname. Call once on the client after mount. */
export function hydrateMultiplayer(): void {
  const saved = readSavedNickname();
  if (saved !== null) {
    multiplayerStore.setState({ nickname: saved });
  }
}

/**
 * Before joining or creating: true when the nickname will be accepted; otherwise asks the
 * nickname field to show why (it watches `nicknameNudge`) and returns false.
 */
export function nicknameReady(): boolean {
  const state = multiplayerStore.getState();
  if (nicknameProblem(state.nickname) === null) {
    return true;
  }
  multiplayerStore.setState({ nicknameNudge: state.nicknameNudge + 1 });
  return false;
}

/** Changes the nickname and saves it (also while invalid, so typing is never lost). */
export function setNickname(nickname: string): void {
  multiplayerStore.setState({ nickname });
  try {
    window.localStorage.setItem(MULTIPLAYER_STORAGE_KEY, JSON.stringify({ nickname }));
  } catch {
    // Storage full or blocked: the nickname still works for this visit.
  }
}

/* ------------------------------------------------------------------------------------------ *
 * Pure updates (unit-tested); the multiplayer system and the UI apply them with setState.
 * ------------------------------------------------------------------------------------------ */

/** True while the chat tab is in front of the player. */
export function chatVisible(state: Pick<MultiplayerState, 'panelOpen' | 'panelTab'>): boolean {
  return state.panelOpen && state.panelTab === 'chat';
}

/** Adds a chat or system line; counts it as unread when it is someone else's chat and the chat is not visible. */
export function withChatLine(state: MultiplayerState, line: ChatLine): Partial<MultiplayerState> {
  if (state.chat.some((existing) => existing.key === line.key)) {
    return {};
  }
  const chat = [...state.chat, line].slice(-CHAT_HISTORY_MAX);
  const unread = line.kind === 'chat' && !line.mine && !chatVisible(state) ? state.unread + 1 : state.unread;
  return { chat, unread };
}

let nextNoticeId = 1;

/** Adds a transient notice (the newest NOTICES_MAX are kept). */
export function withNotice(state: MultiplayerState, text: string, tone: Notice['tone'] = 'info'): Partial<MultiplayerState> {
  const notice: Notice = { id: nextNoticeId, text, tone };
  nextNoticeId += 1;
  return { notices: [...state.notices, notice].slice(-NOTICES_MAX) };
}

/** Removes a notice (it timed out or was dismissed). */
export function dismissNotice(id: number): void {
  multiplayerStore.setState((state) => ({ notices: state.notices.filter((notice) => notice.id !== id) }));
}

/** Opens the in-flight panel on a tab; opening the chat marks it read. */
export function openPanel(tab: PanelTab): void {
  multiplayerStore.setState(() => ({
    panelOpen: true,
    panelTab: tab,
    ...(tab === 'chat' ? { unread: 0 } : {}),
  }));
}

export function closePanel(): void {
  multiplayerStore.setState({ panelOpen: false });
}

/** Clears an ended session's message (back to plain solo). */
export function dismissFailure(): void {
  multiplayerStore.setState((state) => (state.phase === 'failed' ? { phase: 'solo', failure: null } : { failure: null }));
}

/** The session-related part of the state, for when a session ends. Keeps the nickname, invite and failure. */
export const SESSION_RESET: Pick<
  MultiplayerState,
  'room' | 'players' | 'chat' | 'unread' | 'panelOpen' | 'notices' | 'lastGoto' | 'connectionProblem'
> = {
  room: null,
  players: [],
  chat: [],
  unread: 0,
  panelOpen: false,
  notices: [],
  lastGoto: null,
  connectionProblem: null,
};
