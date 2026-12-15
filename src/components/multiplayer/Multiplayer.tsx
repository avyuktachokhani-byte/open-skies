'use client';

import { useEffect, useRef } from 'react';
import { registerFriendsSource } from '@/components/map/friends';
import { MENU_SLOTS, type SessionMode } from '@/components/menu/slots';
import { useEngine } from '@/components/shell/EngineContext';
import { environmentStore } from '@/state/environmentStore';
import { flightStore } from '@/state/flightStore';
import { closePanel, hydrateMultiplayer, multiplayerStore } from '@/state/multiplayerStore';
import { uiStore, updateMenuDraft, useUiStore } from '@/state/uiStore';
import { carryOutGoto } from './goto';
import { PeopleIcon } from './icons';
import { MultiplayerPanel } from './MultiplayerPanel';
import { RoomNotices } from './RoomNotices';
import { ROOM_SESSION_ID, RoomSessionPanel } from './RoomSessionPanel';
import { inviteFromSearch } from './text';
import { openRoomStep } from './ToolbarButtons';

const ROOM_MODE: SessionMode = {
  id: ROOM_SESSION_ID,
  label: 'Fly with friends',
  description: 'Create a room or join one with a code. Up to 16 players.',
  Icon: PeopleIcon,
  Panel: RoomSessionPanel,
};

// The main menu's "Solo or room" step offers rooms next to Solo (menu/slots.ts).
MENU_SLOTS.sessionModes = [...MENU_SLOTS.sessionModes.filter((mode) => mode.id !== ROOM_SESSION_ID), ROOM_MODE];

/**
 * Multiplayer in the page: the in-flight room panel and notices, plus the wiring that has no
 * screen of its own: the saved nickname, share links (`/?room=CODE` opens the join flow), the
 * other players on the minimap and world map, the host's "Everyone go to…", and keeping the
 * room panel and the Time & weather panel from being open together. Render inside <Game>.
 */
export function Multiplayer() {
  const engine = useEngine();
  const started = useUiStore((state) => state.started);
  const overlayOpen = useUiStore((state) => state.overlays.length > 0);
  const inviteHandled = useRef(false);

  useEffect(() => {
    hydrateMultiplayer();
  }, []);

  // A share link: prefill the code and open the join flow, once per page load. Deferred to
  // after GameUi has opened the main menu (its layout effect) or started the flight (?e2e=1),
  // and after a development double mount, whose cleanup resets the menus.
  useEffect(() => {
    if (engine === null || inviteHandled.current) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      inviteHandled.current = true;
      const code = inviteFromSearch(window.location.search);
      if (code === null) {
        return;
      }
      multiplayerStore.setState({ invite: code });
      if (uiStore.getState().started) {
        openRoomStep();
      } else {
        updateMenuDraft({ step: 'session', session: ROOM_SESSION_ID });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [engine]);

  // The other players on the minimap and the world map (an empty list when solo).
  useEffect(() => {
    if (engine === null) {
      return undefined;
    }
    return registerFriendsSource(() =>
      engine.multiplayer.remotePlayers().map((player) => ({
        id: player.id,
        name: player.nick,
        latDeg: player.latDeg,
        lonDeg: player.lonDeg,
        headingDeg: player.headingDeg,
        altitudeM: player.altMslM,
      })),
    );
  }, [engine]);

  // The host's "Everyone go to…" (the host's own included: the server sends it to everyone).
  useEffect(() => {
    if (engine === null) {
      return undefined;
    }
    return multiplayerStore.subscribe((state, previous) => {
      const request = state.lastGoto;
      if (request !== null && request !== previous.lastGoto) {
        carryOutGoto(engine, request).catch((error: unknown) => {
          console.error('Open Skies: could not fly to the place the host chose', error);
        });
      }
    });
  }, [engine]);

  // One right-hand panel at a time; the map, the teleport dialog and menus close the room panel.
  useEffect(() => {
    const unsubscribeRoom = multiplayerStore.subscribe((state, previous) => {
      if (state.panelOpen && !previous.panelOpen && environmentStore.getState().panelOpen) {
        environmentStore.setState({ panelOpen: false });
      }
    });
    const unsubscribeEnvironment = environmentStore.subscribe((state, previous) => {
      if (state.panelOpen && !previous.panelOpen) {
        closePanel();
      }
    });
    const unsubscribeFlight = flightStore.subscribe((state, previous) => {
      if ((state.mapOpen && !previous.mapOpen) || (state.teleportOpen && !previous.teleportOpen)) {
        closePanel();
      }
    });
    return () => {
      unsubscribeRoom();
      unsubscribeEnvironment();
      unsubscribeFlight();
    };
  }, []);

  useEffect(() => {
    if (overlayOpen && multiplayerStore.getState().panelOpen) {
      closePanel();
    }
  }, [overlayOpen]);

  if (engine === null || !started || overlayOpen) {
    return null;
  }
  return (
    <>
      <MultiplayerPanel />
      <RoomNotices />
    </>
  );
}
