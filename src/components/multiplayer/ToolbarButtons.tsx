'use client';

import { ToolbarButton } from '@/components/toolbar/ToolbarButton';
import { flightStore } from '@/state/flightStore';
import { closePanel, openPanel, useMultiplayerStore } from '@/state/multiplayerStore';
import { openMainMenu, updateMenuDraft } from '@/state/uiStore';
import { ChatIcon, PeopleIcon } from './icons';
import { ROOM_SESSION_ID } from './RoomSessionPanel';

/** Opens the main menu's "Solo or room" step with rooms chosen, keeping the present position. */
export function openRoomStep(): void {
  const { aircraftId, handlingMode } = flightStore.getState();
  openMainMenu('session', { aircraftId, handlingMode }, { keepPosition: true });
  updateMenuDraft({ session: ROOM_SESSION_ID });
}

/**
 * Toolbar (order 50). Solo: "Fly with friends" opens the main menu's room step (create, join,
 * browse) without moving the aircraft. In a room: opens or closes the room panel's player list.
 */
export function RoomsButton() {
  const phase = useMultiplayerStore((state) => state.phase);
  const open = useMultiplayerStore((state) => state.panelOpen && state.panelTab === 'players');
  const count = useMultiplayerStore((state) => state.players.length);
  if (phase !== 'online') {
    return <ToolbarButton label="Fly with friends" icon={<PeopleIcon />} testId="toolbar-rooms" onPress={openRoomStep} />;
  }
  return (
    <ToolbarButton
      label={open ? 'Close the room panel' : `Room and players (${count})`}
      icon={<PeopleIcon />}
      pressed={open}
      testId="toolbar-rooms"
      onPress={() => (open ? closePanel() : openPanel('players'))}
    />
  );
}

/** Toolbar (order 60, kept on the bar on phones): chat with the room, with the unread count. Only in a room. */
export function ChatButton() {
  const phase = useMultiplayerStore((state) => state.phase);
  const open = useMultiplayerStore((state) => state.panelOpen && state.panelTab === 'chat');
  const unread = useMultiplayerStore((state) => state.unread);
  if (phase !== 'online') {
    return null;
  }
  const label = open ? 'Close the chat' : unread > 0 ? `Chat (${unread} unread)` : 'Chat';
  return (
    <ToolbarButton
      label={label}
      icon={<ChatIcon />}
      pressed={open}
      badge={unread}
      testId="toolbar-chat"
      onPress={() => (open ? closePanel() : openPanel('chat'))}
    />
  );
}
