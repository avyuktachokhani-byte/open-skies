import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHAT_HISTORY_MAX,
  type ChatLine,
  chatVisible,
  closePanel,
  dismissFailure,
  dismissNotice,
  hydrateMultiplayer,
  INITIAL_MULTIPLAYER_STATE,
  MULTIPLAYER_STORAGE_KEY,
  multiplayerStore,
  nicknameProblem,
  nicknameReady,
  NOTICES_MAX,
  openPanel,
  SESSION_RESET,
  setNickname,
  withChatLine,
  withNotice,
} from '@/state/multiplayerStore';

function chat(key: string, overrides: Partial<ChatLine> = {}): ChatLine {
  return { key, kind: 'chat', fromId: 'Other_01', nick: 'Sam', text: `message ${key}`, ts: 1, mine: false, ...overrides };
}

/** A Storage stand-in for the node test environment. */
class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

beforeEach(() => {
  multiplayerStore.setState(INITIAL_MULTIPLAYER_STATE, true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('nickname', () => {
  it('accepts what the server accepts and explains the rest', () => {
    expect(nicknameProblem('Skylark')).toBeNull();
    expect(nicknameProblem('  Sky   lark  ')).toBeNull();
    expect(nicknameProblem('x'.repeat(20))).toBeNull();
    expect(nicknameProblem('')).toBe('Choose a nickname so others know who you are.');
    expect(nicknameProblem('  ​\t ')).toBe('Choose a nickname so others know who you are.');
    expect(nicknameProblem('x'.repeat(21))).toBe('A nickname can be at most 20 characters.');
  });

  it('asks the field to show the problem before joining with an unusable nickname', () => {
    multiplayerStore.setState({ nickname: '' });
    expect(nicknameReady()).toBe(false);
    expect(nicknameReady()).toBe(false);
    expect(multiplayerStore.getState().nicknameNudge).toBe(2);
    multiplayerStore.setState({ nickname: 'Sam' });
    expect(nicknameReady()).toBe(true);
    expect(multiplayerStore.getState().nicknameNudge).toBe(2);
  });

  it('is saved and loaded again, and survives blocked or broken storage', () => {
    const storage = new MemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
    setNickname('Amelia');
    expect(JSON.parse(storage.getItem(MULTIPLAYER_STORAGE_KEY) ?? '{}')).toEqual({ nickname: 'Amelia' });
    multiplayerStore.setState({ nickname: '' });
    hydrateMultiplayer();
    expect(multiplayerStore.getState().nickname).toBe('Amelia');

    storage.setItem(MULTIPLAYER_STORAGE_KEY, '{not json');
    multiplayerStore.setState({ nickname: 'Kept' });
    hydrateMultiplayer();
    expect(multiplayerStore.getState().nickname).toBe('Kept');

    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
      },
    });
    expect(() => setNickname('Still works')).not.toThrow();
    expect(multiplayerStore.getState().nickname).toBe('Still works');
    expect(() => hydrateMultiplayer()).not.toThrow();
  });
});

describe('chat lines and unread count', () => {
  it("counts other players' chat as unread while the chat is not on screen", () => {
    let state = multiplayerStore.getState();
    state = { ...state, ...withChatLine(state, chat('c1')) };
    state = { ...state, ...withChatLine(state, chat('c2', { mine: true })) };
    state = { ...state, ...withChatLine(state, chat('s1', { kind: 'system', text: 'Sam joined.' })) };
    expect(state.chat.map((line) => line.key)).toEqual(['c1', 'c2', 's1']);
    expect(state.unread).toBe(1);

    state = { ...state, panelOpen: true, panelTab: 'chat' };
    expect(chatVisible(state)).toBe(true);
    state = { ...state, ...withChatLine(state, chat('c3')) };
    expect(state.unread).toBe(1);
  });

  it('ignores a line it already has (the same event delivered twice)', () => {
    const state = { ...multiplayerStore.getState(), chat: [chat('c1')] };
    expect(withChatLine(state, chat('c1'))).toEqual({});
  });

  it(`keeps the last ${CHAT_HISTORY_MAX} lines`, () => {
    let state = multiplayerStore.getState();
    for (let i = 0; i < CHAT_HISTORY_MAX + 5; i += 1) {
      state = { ...state, ...withChatLine(state, chat(`c${i}`)) };
    }
    expect(state.chat).toHaveLength(CHAT_HISTORY_MAX);
    expect(state.chat[0].key).toBe('c5');
  });

  it('opening the chat marks it read; the player list does not', () => {
    multiplayerStore.setState({ unread: 3 });
    openPanel('players');
    expect(multiplayerStore.getState()).toMatchObject({ panelOpen: true, panelTab: 'players', unread: 3 });
    openPanel('chat');
    expect(multiplayerStore.getState()).toMatchObject({ panelOpen: true, panelTab: 'chat', unread: 0 });
    closePanel();
    expect(multiplayerStore.getState().panelOpen).toBe(false);
  });
});

describe('notices and failures', () => {
  it(`shows at most ${NOTICES_MAX} notices, newest last, and removes one by id`, () => {
    for (const text of ['one', 'two', 'three', 'four']) {
      multiplayerStore.setState((state) => withNotice(state, text));
    }
    const notices = multiplayerStore.getState().notices;
    expect(notices.map((notice) => notice.text)).toEqual(['two', 'three', 'four']);
    expect(new Set(notices.map((notice) => notice.id)).size).toBe(3);
    dismissNotice(notices[0].id);
    expect(multiplayerStore.getState().notices.map((notice) => notice.text)).toEqual(['three', 'four']);
  });

  it('dismissing a failure goes back to solo', () => {
    multiplayerStore.setState({ phase: 'failed', failure: { code: 'room-full' } });
    dismissFailure();
    expect(multiplayerStore.getState()).toMatchObject({ phase: 'solo', failure: null });
  });

  it('a session reset clears the room but keeps the nickname and the invite', () => {
    multiplayerStore.setState({ nickname: 'Sam', invite: 'ABC234', unread: 2, panelOpen: true, chat: [chat('c1')] });
    multiplayerStore.setState(SESSION_RESET);
    expect(multiplayerStore.getState()).toMatchObject({ nickname: 'Sam', invite: 'ABC234', unread: 0, panelOpen: false, chat: [] });
  });
});
