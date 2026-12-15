'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { SessionPanelProps } from '@/components/menu/slots';
import { useEngine } from '@/components/shell/EngineContext';
import { Button, Segmented, Tabs, tabPanelProps, type SegmentOption } from '@/components/ui';
import { PlaneIcon } from '@/components/ui/icons';
import { fetchPublicRooms, RoomsApiError } from '@/engine/net/roomsApi';
import { MAX_PLAYERS, type PublicRoom } from '@/shared/protocol';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import {
  dismissFailure,
  multiplayerStore,
  nicknameProblem,
  nicknameReady,
  setNickname,
  useMultiplayerStore,
} from '@/state/multiplayerStore';
import { HERE, updateMenuDraft } from '@/state/uiStore';
import { withDestination } from './goto';
import { CrownIcon, LeaveIcon, RefreshIcon } from './icons';
import { ShareLink } from './ShareLink';
import { connectionProblemText, failureText, publicRoomText, roomCodeFromInput } from './text';
import { useRemotePlayers } from './useRemotePlayers';
import styles from './multiplayer.module.css';

/** The id of the rooms choice on the main menu's last step (uiStore `menu.session`). */
export const ROOM_SESSION_ID = 'room';

type Mode = 'create' | 'join' | 'browse';

const MODE_TABS: readonly { id: Mode; label: string }[] = [
  { id: 'create', label: 'Create' },
  { id: 'join', label: 'Join' },
  { id: 'browse', label: 'Public rooms' },
];

type Visibility = 'private' | 'public';

const VISIBILITY_OPTIONS: readonly SegmentOption<Visibility>[] = [
  { value: 'private', label: 'Private', detail: 'Code or link only' },
  { value: 'public', label: 'Public', detail: 'Listed for everyone' },
];

/**
 * The main menu's "Solo or room" step when "Fly with friends" is chosen: nickname, then create
 * a room (private or public), join one by code or link, or pick a public one. Once in the room:
 * its code and share link, who is there, and Fly (from the chosen place, or next to a friend).
 */
export function RoomSessionPanel({ target, fly }: SessionPanelProps) {
  const phase = useMultiplayerStore((state) => state.phase);
  const invite = useMultiplayerStore((state) => state.invite);
  const [mode, setMode] = useState<Mode>(invite !== null ? 'join' : 'create');
  const idPrefix = useId();

  return (
    <div className={styles.session} data-testid="room-session">
      <NicknameField />
      {phase === 'online' ? (
        <InRoom target={target} fly={fly} />
      ) : (
        <>
          <Tabs label="How to fly together" tabs={MODE_TABS} selected={mode} onSelect={setMode} idPrefix={idPrefix} />
          <div {...tabPanelProps(idPrefix, mode)} className={styles.sessionTab}>
            {mode === 'create' ? <CreateRoom /> : null}
            {mode === 'join' ? <JoinRoom /> : null}
            {mode === 'browse' ? <BrowseRooms /> : null}
          </div>
          <AttemptStatus />
        </>
      )}
    </div>
  );
}

function NicknameField() {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const nickname = useMultiplayerStore((state) => state.nickname);
  const nudge = useMultiplayerStore((state) => state.nicknameNudge);
  const phase = useMultiplayerStore((state) => state.phase);
  const [touched, setTouched] = useState(false);
  const [seenNudge, setSeenNudge] = useState(nudge);
  const problem = nicknameProblem(nickname);
  const locked = phase === 'online' || phase === 'connecting';
  const tooLong = problem !== null && nickname.trim() !== '';
  const showProblem = problem !== null && (touched || tooLong || nudge !== seenNudge);

  useEffect(() => {
    // A join or create was refused because of the nickname: bring the field to the player.
    if (nudge !== seenNudge) {
      inputRef.current?.focus();
    }
  }, [nudge, seenNudge]);

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.fieldLabel}>
        Your nickname
      </label>
      <input
        ref={inputRef}
        id={id}
        className={styles.input}
        value={nickname}
        autoComplete="nickname"
        spellCheck={false}
        maxLength={40}
        placeholder="e.g. Skylark"
        disabled={locked}
        aria-invalid={showProblem}
        aria-describedby={`${id}-hint`}
        data-testid="room-nickname"
        onChange={(event) => setNickname(event.target.value)}
        onBlur={() => {
          setTouched(true);
          setSeenNudge(nudge);
        }}
      />
      <p id={`${id}-hint`} className={showProblem ? styles.fieldError : styles.fieldHint} data-testid="room-nickname-hint">
        {showProblem ? problem : locked ? 'Leave the room to change it.' : 'Shown to everyone in the room. 1 to 20 characters.'}
      </p>
    </div>
  );
}

function CreateRoom() {
  const engine = useEngine();
  const phase = useMultiplayerStore((state) => state.phase);
  const [visibility, setVisibility] = useState<Visibility>('private');
  const busy = phase === 'connecting';
  const create = () => {
    if (engine === null || !nicknameReady()) {
      return;
    }
    engine.multiplayer.connect({ nick: multiplayerStore.getState().nickname, create: { public: visibility === 'public' } });
  };
  return (
    <div className={styles.stack}>
      <Segmented
        label="Who can join"
        options={VISIBILITY_OPTIONS}
        value={visibility}
        onChange={setVisibility}
        testId="room-visibility"
      />
      <Button variant="primary" disabled={engine === null || busy} data-testid="room-create" onClick={create}>
        Create room
      </Button>
    </div>
  );
}

function JoinRoom() {
  const engine = useEngine();
  const id = useId();
  const invite = useMultiplayerStore((state) => state.invite);
  const phase = useMultiplayerStore((state) => state.phase);
  const [text, setText] = useState(invite ?? '');
  const [touched, setTouched] = useState(false);
  const code = roomCodeFromInput(text);
  const busy = phase === 'connecting';
  const showProblem = touched && code === null;

  const join = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (engine === null || code === null || !nicknameReady()) {
      return;
    }
    engine.multiplayer.connect({ nick: multiplayerStore.getState().nickname, room: code });
  };

  return (
    <form className={styles.stack} onSubmit={join} noValidate>
      <div className={styles.field}>
        <label htmlFor={id} className={styles.fieldLabel}>
          Room code or link
        </label>
        <input
          id={id}
          className={`${styles.input} ${styles.codeInput}`}
          value={text}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={200}
          placeholder="ABC234"
          aria-invalid={showProblem}
          aria-describedby={`${id}-hint`}
          data-testid="room-code"
          onChange={(event) => setText(event.target.value)}
        />
        <p id={`${id}-hint`} className={showProblem ? styles.fieldError : styles.fieldHint}>
          {showProblem
            ? 'A room code has 6 letters and digits, like ABC234.'
            : 'The 6 characters your friend shared, or their whole link.'}
        </p>
      </div>
      <Button type="submit" variant="primary" disabled={engine === null || busy} data-testid="room-join">
        Join room
      </Button>
    </form>
  );
}

type RoomList =
  | { phase: 'loading' }
  | { phase: 'ready'; rooms: PublicRoom[]; at: number }
  | { phase: 'error'; message: string };

function BrowseRooms() {
  const engine = useEngine();
  const busy = useMultiplayerStore((state) => state.phase === 'connecting');
  const [list, setList] = useState<RoomList>({ phase: 'loading' });
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setList({ phase: 'loading' });
    fetchPublicRooms('', controller.signal).then(
      (rooms) => {
        if (!controller.signal.aborted) {
          setList({ phase: 'ready', rooms, at: Date.now() });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setList({
          phase: 'error',
          message:
            error instanceof RoomsApiError
              ? failureText({ code: error.code })
              : 'The list of rooms could not be loaded. Check your connection and refresh.',
        });
      },
    );
  }, []);

  useEffect(() => {
    // Loaded once when the tab opens; the Refresh button loads it again.
    const first = window.setTimeout(refresh, 0);
    return () => {
      window.clearTimeout(first);
      abortRef.current?.abort();
    };
  }, [refresh]);

  const join = (code: string) => {
    if (engine === null || !nicknameReady()) {
      return;
    }
    engine.multiplayer.connect({ nick: multiplayerStore.getState().nickname, room: code });
  };

  return (
    <div className={styles.stack}>
      <div className={styles.listHeader}>
        <span className={styles.fieldLabel} id="public-rooms-heading">
          Public rooms
        </span>
        <Button variant="ghost" icon={<RefreshIcon size={18} />} data-testid="rooms-refresh" onClick={refresh}>
          Refresh
        </Button>
      </div>
      <div aria-live="polite" aria-busy={list.phase === 'loading'} data-testid="rooms-list">
        {list.phase === 'loading' ? <p className={styles.fieldHint}>Looking for rooms…</p> : null}
        {list.phase === 'error' ? (
          <p className={styles.fieldError} role="alert" data-testid="rooms-error">
            {list.message}
          </p>
        ) : null}
        {list.phase === 'ready' && list.rooms.length === 0 ? (
          <p className={styles.fieldHint} data-testid="rooms-empty">
            No public rooms right now. Create one and invite friends.
          </p>
        ) : null}
        {list.phase === 'ready' && list.rooms.length > 0 ? (
          <ul className={styles.roomList} aria-labelledby="public-rooms-heading">
            {list.rooms.map((room) => {
              const full = room.players >= Math.min(room.maxPlayers, MAX_PLAYERS);
              return (
                <li key={room.code} className={styles.roomRow} data-testid="rooms-row" data-code={room.code}>
                  <span className={styles.roomText}>
                    <span className={styles.roomCode}>{room.code}</span>
                    <span className={styles.fieldHint}>{publicRoomText(room, list.at)}</span>
                  </span>
                  <Button disabled={engine === null || busy || full} onClick={() => join(room.code)} aria-label={`Join room ${room.code}`}>
                    {full ? 'Full' : 'Join'}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/** Joining / creating in progress, a connection that takes long, or why the last attempt failed. */
function AttemptStatus() {
  const engine = useEngine();
  const phase = useMultiplayerStore((state) => state.phase);
  const failure = useMultiplayerStore((state) => state.failure);
  const problem = useMultiplayerStore((state) => state.connectionProblem);
  if (phase === 'connecting') {
    return (
      <div className={styles.status} role="status" data-testid="room-status">
        <span className={styles.spinner} aria-hidden="true" />
        <span className={styles.statusText}>{problem !== null ? connectionProblemText(problem) : 'Connecting to the room…'}</span>
        <Button variant="ghost" onClick={() => engine?.multiplayer.leave()} data-testid="room-cancel">
          Cancel
        </Button>
      </div>
    );
  }
  if (phase === 'failed' && failure !== null) {
    return (
      <div className={`${styles.status} ${styles.statusError}`} role="alert" data-testid="room-error" data-code={failure.code}>
        <span className={styles.statusText}>{failureText(failure)}</span>
        <Button variant="ghost" onClick={dismissFailure}>
          OK
        </Button>
      </div>
    );
  }
  return null;
}

function InRoom({ target, fly }: Pick<SessionPanelProps, 'target' | 'fly'>) {
  const engine = useEngine();
  const room = useMultiplayerStore((state) => state.room);
  const players = useMultiplayerStore((state) => state.players);
  const remotes = useRemotePlayers(engine, 2);
  const [busy, setBusy] = useState(false);
  if (room === null) {
    return null;
  }
  // Join a friend: the host if that is someone else, else whoever is nearest.
  const friend = remotes.find((player) => player.isHost) ?? remotes[0] ?? null;

  const flyNextTo = async (id: string, nick: string) => {
    if (engine === null) {
      return;
    }
    setBusy(true);
    try {
      // Applies the aircraft and handling, closes the menu; then the aircraft goes behind the friend.
      await fly(HERE);
      await withDestination(nick, engine.multiplayer.flyToFriend(id));
    } finally {
      setBusy(false);
    }
  };
  const flyFromPlace = async () => {
    if (target === null) {
      return;
    }
    setBusy(true);
    try {
      await fly(target);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.stack} data-testid="room-joined">
      <div className={styles.roomBanner}>
        <span className={styles.fieldLabel}>{room.isPublic ? 'Public room' : 'Private room'}</span>
        <span className={styles.bigCode} data-testid="room-code-display">
          {room.code}
        </span>
      </div>
      <ShareLink code={room.code} />
      <div>
        <span className={styles.fieldLabel} id="room-players-heading">
          In the room ({players.length} of {MAX_PLAYERS})
        </span>
        <ul className={styles.chipList} aria-labelledby="room-players-heading" data-testid="room-players">
          {players.map((player) => (
            <li key={player.id} className={styles.chip}>
              {player.isHost ? <CrownIcon size={14} /> : null}
              <span>{player.nick}</span>
              {player.isHost ? <span className={styles.visuallyHidden}>(host)</span> : null}
              <span className={styles.chipDetail}>
                {player.isYou ? 'you' : AIRCRAFT_DATA[player.aircraft].name.split(' ').slice(0, 2).join(' ')}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.flyRow}>
        {target !== null ? (
          <Button variant="primary" size="large" icon={<PlaneIcon />} disabled={busy || engine === null} data-testid="room-fly" onClick={() => void flyFromPlace()}>
            Fly
          </Button>
        ) : null}
        {friend !== null ? (
          <Button
            variant={target === null ? 'primary' : 'secondary'}
            size={target === null ? 'large' : 'normal'}
            disabled={busy || engine === null}
            data-testid="room-fly-to-friend"
            onClick={() => void flyNextTo(friend.id, friend.nick)}
          >
            Fly next to {friend.nick}
          </Button>
        ) : null}
        {target === null && friend === null ? (
          <Button variant="primary" data-testid="room-choose-place" onClick={() => updateMenuDraft({ step: 'location' })}>
            Choose a start location
          </Button>
        ) : null}
        <Button variant="ghost" icon={<LeaveIcon size={18} />} data-testid="room-leave" onClick={() => engine?.multiplayer.leave()}>
          Leave room
        </Button>
      </div>
    </div>
  );
}
