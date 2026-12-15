'use client';

/**
 * The in-flight toolbar's buttons (top right). EXTENSION POINT for other features:
 *
 *   1. Write a component that renders one <ToolbarButton> (./ToolbarButton.tsx): give it a
 *      label, an icon from src/components/ui/icons.tsx (or your own inline SVG), `onPress`, and
 *      `pressed` / `shortcut` where they apply. Use `useEngine()` and the stores inside it.
 *   2. Add an entry to TOOLBAR_ITEMS below with a unique id and an `order`. Planned slots:
 *        10 view (built in)   20 map   30 teleport / search   40 time & weather
 *        50 rooms             60 chat  80 settings (built in) 90 menu (built in)
 *   3. Set `pinned: true` only for buttons that must stay on the bar on phones. On narrow
 *      screens, when there are more than four items, the unpinned ones move into a "More" list
 *      (the same component renders as a labelled row there; see ToolbarPlacement).
 *
 * The toolbar is hidden while the main menu is open and covered by the other overlays.
 */
import type { ComponentType } from 'react';
import { EnvironmentButton } from '@/components/environment/EnvironmentButton';
import { MapButton } from '@/components/map/MapButton';
import { ChatButton, RoomsButton } from '@/components/multiplayer/ToolbarButtons';
import { useEngine } from '@/components/shell/EngineContext';
import { CameraIcon, CockpitIcon, MenuIcon, SettingsIcon } from '@/components/ui/icons';
import { useKeyLabel } from '@/components/settings/useKeyLabel';
import { TeleportButton } from '@/components/teleport/TeleportButton';
import { useFlightStore } from '@/state/flightStore';
import { openOverlay } from '@/state/uiStore';
import { ToolbarButton } from './ToolbarButton';

export interface ToolbarItem {
  /** Unique, also the test id suffix (`toolbar-<id>`). */
  id: string;
  /** Left-to-right position; see the planned slots above. */
  order: number;
  /** Stays on the bar on narrow screens. */
  pinned?: boolean;
  /** Renders one <ToolbarButton>. */
  Component: ComponentType;
}

/** Same as the C key: switches between the chase camera and the cockpit view at once. */
function ViewButton() {
  const engine = useEngine();
  const view = useFlightStore((state) => state.view);
  const shortcut = useKeyLabel('view');
  const cockpit = view === 'cockpit';
  return (
    <ToolbarButton
      label={cockpit ? 'Switch to the outside view' : 'Switch to the cockpit view'}
      icon={cockpit ? <CameraIcon /> : <CockpitIcon />}
      shortcut={shortcut}
      testId="toolbar-view"
      onPress={() => engine?.toggleView()}
    />
  );
}

function SettingsButton() {
  return (
    <ToolbarButton
      label="Settings"
      icon={<SettingsIcon />}
      testId="toolbar-settings"
      onPress={() => openOverlay({ kind: 'settings', tab: 'graphics' })}
    />
  );
}

/** Pauses and opens the pause menu (the same as Escape). */
function MenuButton() {
  return (
    <ToolbarButton
      label="Pause and menu"
      icon={<MenuIcon />}
      shortcut="Esc"
      testId="toolbar-menu"
      onPress={() => openOverlay({ kind: 'pause' })}
    />
  );
}

export const TOOLBAR_ITEMS: readonly ToolbarItem[] = [
  { id: 'view', order: 10, pinned: true, Component: ViewButton },
  { id: 'map', order: 20, Component: MapButton },
  { id: 'teleport', order: 30, Component: TeleportButton },
  { id: 'time-weather', order: 40, Component: EnvironmentButton },
  { id: 'rooms', order: 50, Component: RoomsButton },
  { id: 'chat', order: 60, pinned: true, Component: ChatButton },
  { id: 'settings', order: 80, Component: SettingsButton },
  { id: 'menu', order: 90, pinned: true, Component: MenuButton },
];
