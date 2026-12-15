/**
 * The multiplayer system's bridge from NetClient events to the store the UI reads, with real
 * NetClients talking to a real RoomHub in process (tests/unit/net/fakeNet.ts), on a fake clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { MultiplayerBridge, RECONNECT_NOTICE_MS } from '@/engine/net/MultiplayerSystem';
import { NetClient } from '@/engine/net/netClient';
import { DEFAULT_SERVER_CONFIG } from '@/server/config';
import { MemoryRoomStore } from '@/server/memoryRoomStore';
import { RoomHub } from '@/server/roomHub';
import { INITIAL_MULTIPLAYER_STATE, type MultiplayerState } from '@/state/multiplayerStore';
import { HubNetwork } from '../net/fakeNet';

const START = 1_797_000_000_000;
const URL = 'ws://a';

interface Seat {
  client: NetClient;
  store: StoreApi<MultiplayerState>;
  bridge: MultiplayerBridge;
  /** Every phase the store went through, in order (repeats removed). */
  phases: string[];
}

describe('MultiplayerBridge', () => {
  let hub: RoomHub;
  let network: HubNetwork;
  const seats: Seat[] = [];

  const seat = (): Seat => {
    const client = new NetClient(network.clientOptions());
    const store = createStore<MultiplayerState>()(() => INITIAL_MULTIPLAYER_STATE);
    const phases: string[] = [];
    store.subscribe((state) => {
      if (phases.at(-1) !== state.phase) {
        phases.push(state.phase);
      }
    });
    const result = { client, store, bridge: new MultiplayerBridge(client, store), phases };
    seats.push(result);
    return result;
  };

  const create = async (nick: string, isPublic = false) => {
    const s = seat();
    s.bridge.attempt(null);
    s.client.connect({ url: URL, nick, aircraft: 'c172s', create: { public: isPublic } });
    await vi.advanceTimersByTimeAsync(0);
    return s;
  };

  const join = async (nick: string, code: string) => {
    const s = seat();
    s.bridge.attempt(code);
    s.client.connect({ url: URL, nick, aircraft: 'da62', room: code });
    await vi.advanceTimersByTimeAsync(0);
    return s;
  };

  const texts = (s: Seat) => s.store.getState().chat.map((line) => `${line.kind}:${line.mine ? 'me:' : ''}${line.text}`);
  const notices = (s: Seat) => s.store.getState().notices.map((notice) => notice.text);

  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    hub = new RoomHub({ store: new MemoryRoomStore(), config: DEFAULT_SERVER_CONFIG, instanceId: 'inst-a' });
    network = new HubNetwork({ [URL]: hub });
  });

  afterEach(async () => {
    for (const s of seats.splice(0)) {
      s.client.leave();
      s.bridge.dispose();
    }
    const done = hub.shutdown();
    await vi.advanceTimersByTimeAsync(2000);
    await done;
    vi.useRealTimers();
  });

  it('create, join, roster lines and notices, chat with unread, go to, and the host leaving', async () => {
    const alice = await create('Alice', true);
    expect(alice.phases).toEqual(['connecting', 'online']);
    const room = alice.store.getState().room;
    expect(room).toMatchObject({ isPublic: true, isHost: true });
    expect(alice.store.getState().players).toEqual([
      expect.objectContaining({ nick: 'Alice', isHost: true, isYou: true, aircraft: 'c172s' }),
    ]);
    // Her own arrival is not news.
    expect(texts(alice)).toEqual([]);
    expect(notices(alice)).toEqual([]);

    const bob = await join('Bob', room?.code ?? '');
    expect(bob.store.getState().phase).toBe('online');
    expect(bob.store.getState().players.map((p) => `${p.nick}${p.isHost ? '*' : ''}${p.isYou ? '(me)' : ''}`)).toEqual([
      'Alice*',
      'Bob(me)',
    ]);
    expect(notices(bob)).toEqual([]);
    expect(texts(alice)).toEqual(['system:Bob joined.']);
    expect(notices(alice)).toEqual(['Bob joined the room.']);

    alice.client.sendChat('Hello Bob');
    await vi.advanceTimersByTimeAsync(0);
    expect(texts(alice).at(-1)).toBe('chat:me:Hello Bob');
    expect(texts(bob).at(-1)).toBe('chat:Hello Bob');
    expect(alice.store.getState().unread).toBe(0);
    expect(bob.store.getState().unread).toBe(1);
    // With the chat on screen nothing is unread.
    alice.store.setState({ panelOpen: true, panelTab: 'chat' });
    bob.client.sendChat('On my way');
    await vi.advanceTimersByTimeAsync(0);
    expect(alice.store.getState().unread).toBe(0);
    expect(texts(alice).at(-1)).toBe('chat:On my way');

    expect(alice.client.gotoAll({ lat: 48.8584, lon: 2.2945, label: 'Eiffel Tower' })).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    for (const s of [alice, bob]) {
      expect(s.store.getState().lastGoto).toMatchObject({ nick: 'Alice', latDeg: 48.8584, lonDeg: 2.2945, label: 'Eiffel Tower' });
    }
    expect(texts(alice).at(-1)).toBe('system:You sent everyone to Eiffel Tower.');
    expect(texts(bob).at(-1)).toBe('system:Alice sent everyone to Eiffel Tower.');
    expect(notices(bob)).toContain('Alice sent everyone to Eiffel Tower.');

    alice.client.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(alice.store.getState()).toMatchObject({ phase: 'solo', failure: null, room: null, players: [], chat: [] });
    expect(bob.store.getState().room?.isHost).toBe(true);
    expect(bob.store.getState().players.map((p) => p.nick)).toEqual(['Bob']);
    expect(texts(bob)).toEqual(expect.arrayContaining(['system:Alice left.', 'system:You are now the host.']));
    expect(notices(bob)).toEqual(expect.arrayContaining(['Alice left the room.', 'You are now the host.']));
  });

  it('a short reconnect is invisible; one that lasts longer than two seconds is shown', async () => {
    const alice = await create('Alice');
    const bob = await join('Bob', alice.store.getState().room?.code ?? '');
    const bobId = bob.store.getState().room?.you;

    // The connection drops (as when the server terminates it) and comes straight back.
    network.pipes.at(-1)?.pipe.shut(1006, '');
    await vi.advanceTimersByTimeAsync(0);
    expect(bob.client.status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(1000);
    expect(bob.client.status).toBe('online');
    expect(bob.store.getState().room?.you).toBe(bobId);
    await vi.advanceTimersByTimeAsync(RECONNECT_NOTICE_MS * 2);
    expect(bob.phases).toEqual(['connecting', 'online']);
    expect(bob.store.getState().connectionProblem).toBeNull();
    // Alice never saw Bob leave.
    expect(texts(alice)).toEqual(['system:Bob joined.']);

    // Now the server cannot be reached for a while.
    network.down.add(URL);
    network.pipes.at(-1)?.pipe.shut(1006, '');
    await vi.advanceTimersByTimeAsync(RECONNECT_NOTICE_MS - 100);
    expect(bob.store.getState().connectionProblem).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(bob.store.getState().connectionProblem).not.toBeNull();
    expect(bob.store.getState().phase).toBe('online');

    network.down.delete(URL);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(bob.client.status).toBe('online');
    expect(bob.store.getState().connectionProblem).toBeNull();
  });

  it('a room that does not exist ends the attempt with its code', async () => {
    const carol = await join('Carol', 'ZZ22ZZ');
    expect(carol.phases).toEqual(['connecting', 'failed']);
    expect(carol.store.getState().failure).toMatchObject({ code: 'room-not-found', roomCode: 'ZZ22ZZ' });
    expect(carol.store.getState().notices).toEqual([]);
  });
});
