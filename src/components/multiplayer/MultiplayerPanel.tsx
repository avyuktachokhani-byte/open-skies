'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { SearchBox } from '@/components/search/SearchBox';
import { useEngine } from '@/components/shell/EngineContext';
import { Button, IconButton, Panel, Tabs, tabPanelProps, useKeyboardHints, type TabItem } from '@/components/ui';
import { CloseIcon } from '@/components/ui/icons';
import type { SearchResult } from '@/data/gazetteer/search';
import { formatRange } from '@/engine/render/RemoteAircraftTags';
import { describeApproach } from '@/lib/approach';
import { MAX_PLAYERS } from '@/shared/protocol';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import { closePanel, openPanel, useMultiplayerStore, type ChatLine, type PanelTab, type RosterEntry } from '@/state/multiplayerStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUiStore } from '@/state/uiStore';
import { withDestination } from './goto';
import { CrownIcon, FlagIcon, LeaveIcon, SendIcon } from './icons';
import { ShareLink } from './ShareLink';
import { chatDraft, chatTime } from './text';
import { useRemotePlayers } from './useRemotePlayers';
import styles from './multiplayer.module.css';

/**
 * The room panel in flight (toolbar "Room and players" / "Chat"): who is in the room and how
 * far away, "Fly to" a friend, the host's "Everyone go to…", the invite link, leaving, and the
 * room's text chat. Non-modal, on the right like Time & weather: the flight goes on while it is
 * open. Escape closes it (also from the chat box).
 */
export function MultiplayerPanel() {
  const engine = useEngine();
  const open = useMultiplayerStore((state) => state.panelOpen);
  const online = useMultiplayerStore((state) => state.phase === 'online');
  const started = useUiStore((state) => state.started);
  const overlayOpen = useUiStore((state) => state.overlays.length > 0);
  if (!open || !online || engine === null || !started || overlayOpen) {
    return null;
  }
  return <PanelBody />;
}

function PanelBody() {
  const titleId = useId();
  const idPrefix = useId();
  const room = useMultiplayerStore((state) => state.room);
  const tab = useMultiplayerStore((state) => state.panelTab);
  const players = useMultiplayerStore((state) => state.players.length);
  const unread = useMultiplayerStore((state) => state.unread);
  if (room === null) {
    return null;
  }
  const tabs: readonly TabItem<PanelTab>[] = [
    { id: 'players', label: `Players (${players})` },
    { id: 'chat', label: unread > 0 ? `Chat (${unread} new)` : 'Chat' },
  ];

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      // Closes the panel rather than opening the pause menu.
      event.stopPropagation();
      event.preventDefault();
      closePanel();
    }
  };

  return (
    <Panel className={styles.panel} role="region" aria-labelledby={titleId} data-testid="multiplayer-panel" onKeyDown={onKeyDown}>
      <div className={styles.panelHeader}>
        <h2 id={titleId} className={styles.panelTitle}>
          {room.isPublic ? 'Public room' : 'Private room'}{' '}
          <span className={styles.panelCode} data-testid="mp-room-code">
            {room.code}
          </span>
        </h2>
        <IconButton label="Close the room panel" icon={<CloseIcon />} plain onClick={closePanel} data-testid="mp-close" />
      </div>
      <Tabs label="Room" tabs={tabs} selected={tab} onSelect={openPanel} idPrefix={idPrefix} />
      <div {...tabPanelProps(idPrefix, tab)} className={styles.panelTab}>
        {tab === 'players' ? <PlayersTab /> : <ChatTab />}
      </div>
    </Panel>
  );
}

function PlayersTab() {
  const engine = useEngine();
  const room = useMultiplayerStore((state) => state.room);
  const players = useMultiplayerStore((state) => state.players);
  const units = useSettingsStore((state) => state.units);
  const remotes = useRemotePlayers(engine);
  const [busy, setBusy] = useState(false);
  if (room === null || engine === null) {
    return null;
  }
  const host = players.find((player) => player.isHost) ?? null;

  const flyTo = async (player: RosterEntry) => {
    setBusy(true);
    closePanel();
    try {
      await withDestination(player.nick, engine.multiplayer.flyToFriend(player.id));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.stack}>
      <p className={styles.fieldHint}>
        {players.length} of {MAX_PLAYERS} players
      </p>
      <ul className={styles.playerList} data-testid="mp-players">
        {players.map((player) => {
          const remote = remotes.find((entry) => entry.id === player.id) ?? null;
          return (
            <li
              key={player.id}
              className={styles.playerRow}
              data-testid="mp-player"
              data-player-id={player.id}
              data-you={player.isYou}
              data-host={player.isHost}
            >
              <span className={styles.playerText}>
                <span className={styles.playerName}>
                  <span className={styles.playerNick}>{player.nick}</span>
                  {player.isYou ? <span className={styles.badge}>You</span> : null}
                  {player.isHost ? (
                    <span className={`${styles.badge} ${styles.hostBadge}`}>
                      <CrownIcon size={12} aria-hidden="true" />
                      Host
                    </span>
                  ) : null}
                </span>
                <span className={styles.playerDetail}>
                  {AIRCRAFT_DATA[player.aircraft].short}
                  {player.isYou ? null : (
                    <>
                      {' · '}
                      <span data-testid="mp-player-distance">
                        {remote === null ? 'position not known yet' : `${formatRange(remote.distanceM, units)} away`}
                      </span>
                    </>
                  )}
                </span>
              </span>
              {player.isYou ? null : (
                <Button
                  disabled={busy || remote === null}
                  aria-label={`Fly to ${player.nick}`}
                  data-testid="mp-fly-to"
                  onClick={() => void flyTo(player)}
                >
                  Fly to
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {room.isHost ? <EveryoneGoTo /> : (
        <p className={styles.fieldHint} data-testid="mp-goto-hint">
          {host === null ? 'The host' : host.nick} can send everyone to a place.
        </p>
      )}
      <ShareLink code={room.code} compact />
      <Button variant="ghost" icon={<LeaveIcon size={18} />} data-testid="mp-leave" onClick={() => engine.multiplayer.leave()}>
        Leave room and fly solo
      </Button>
    </div>
  );
}

/** Host only: pick a place, confirm, and everyone in the room (the host too) flies there. */
function EveryoneGoTo() {
  const engine = useEngine();
  const units = useSettingsStore((state) => state.units);
  const [stage, setStage] = useState<'closed' | 'search' | 'confirm'>('closed');
  const [place, setPlace] = useState<SearchResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const approach = describeApproach(units);
  if (engine === null) {
    return null;
  }

  const choose = (result: SearchResult) => {
    setPlace(result);
    setStage('confirm');
  };
  const send = () => {
    if (place === null) {
      return;
    }
    const sent = engine.multiplayer.gotoAll({ latDeg: place.latDeg, lonDeg: place.lonDeg, label: place.name });
    if (sent) {
      setStage('closed');
      setPlace(null);
      setProblem(null);
    } else {
      setProblem('Not sent: the connection to the room is down, or you are no longer the host.');
    }
  };
  const cancel = () => {
    setStage('closed');
    setPlace(null);
    setProblem(null);
  };

  if (stage === 'closed') {
    return (
      <Button icon={<FlagIcon size={18} />} data-testid="mp-goto-open" onClick={() => setStage('search')}>
        Everyone go to…
      </Button>
    );
  }
  return (
    <section className={styles.gotoBox} aria-label="Send everyone to a place" data-testid="mp-goto">
      {stage === 'search' || place === null ? (
        <>
          <SearchBox label="Send everyone to" autoFocus limit={5} onSelect={choose} />
          <Button variant="ghost" data-testid="mp-goto-cancel" onClick={cancel}>
            Cancel
          </Button>
        </>
      ) : (
        <>
          <p className={styles.gotoText} data-testid="mp-goto-confirm-text">
            Send everyone to <strong>{place.name}</strong>? Each player, you included, is placed {approach.distance} out and{' '}
            {approach.height} above the ground, pointed at it.
          </p>
          {problem !== null ? (
            <p className={styles.fieldError} role="alert">
              {problem}
            </p>
          ) : null}
          <div className={styles.buttonRow}>
            <Button variant="primary" data-testid="mp-goto-send" onClick={send}>
              Send everyone
            </Button>
            <Button variant="ghost" data-testid="mp-goto-cancel" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function ChatTab() {
  const engine = useEngine();
  const keyHints = useKeyboardHints();
  const id = useId();
  const chat = useMultiplayerStore((state) => state.chat);
  const logRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const draft = chatDraft(text);

  useLayoutEffect(() => {
    // Newest at the bottom, in view.
    const log = logRef.current;
    if (log !== null) {
      log.scrollTop = log.scrollHeight;
    }
  }, [chat.length]);

  useEffect(() => {
    // Opening the chat puts the cursor in the box on devices with a keyboard (not on touch
    // screens, where it would raise the on-screen keyboard over the flight).
    if (window.matchMedia('(pointer: fine)').matches) {
      inputRef.current?.focus();
    }
  }, []);

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (engine === null || draft.text === null) {
      return;
    }
    if (engine.multiplayer.sendChat(draft.text)) {
      setText('');
      setProblem(null);
    } else {
      setProblem('Not sent: too many messages waiting. Wait a moment and try again.');
    }
  };

  return (
    <div className={styles.chat}>
      <ol ref={logRef} className={styles.chatLog} role="log" aria-label="Chat messages" data-testid="mp-chat-log">
        {chat.length === 0 ? <li className={styles.chatEmpty}>No messages yet. Say hello.</li> : null}
        {chat.map((line) => (
          <ChatLineView key={line.key} line={line} />
        ))}
      </ol>
      <form className={styles.chatForm} onSubmit={send}>
        <label htmlFor={id} className={styles.visuallyHidden}>
          Message to the room
        </label>
        <input
          ref={inputRef}
          id={id}
          className={styles.input}
          value={text}
          placeholder="Message the room"
          autoComplete="off"
          enterKeyHint="send"
          aria-invalid={draft.tooLong}
          aria-describedby={`${id}-counter`}
          data-testid="mp-chat-input"
          onChange={(event) => setText(event.target.value)}
        />
        <IconButton label="Send" icon={<SendIcon />} type="submit" disabled={draft.text === null} data-testid="mp-chat-send" />
      </form>
      <p className={styles.chatMeta}>
        <span className={draft.tooLong ? styles.fieldError : styles.fieldHint} role={problem !== null ? 'alert' : undefined} data-testid="mp-chat-error">
          {problem ?? (draft.tooLong ? 'Too long to send.' : keyHints ? 'Enter sends. Esc closes.' : '')}
        </span>
        <span id={`${id}-counter`} className={draft.tooLong ? styles.fieldError : styles.fieldHint} data-testid="mp-chat-counter">
          {draft.counter}
        </span>
      </p>
    </div>
  );
}

function ChatLineView({ line }: { line: ChatLine }) {
  if (line.kind === 'system') {
    return (
      <li className={styles.chatSystem} data-testid="mp-chat-line" data-kind="system">
        {line.text}
      </li>
    );
  }
  return (
    <li className={line.mine ? `${styles.chatLine} ${styles.chatMine}` : styles.chatLine} data-testid="mp-chat-line" data-kind="chat" data-mine={line.mine}>
      <span className={styles.chatHead}>
        <span className={styles.chatNick}>{line.mine ? 'You' : line.nick}</span>
        <time className={styles.chatTime} dateTime={new Date(line.ts).toISOString()}>
          {chatTime(line.ts)}
        </time>
      </span>
      <span className={styles.chatText}>{line.text}</span>
    </li>
  );
}
