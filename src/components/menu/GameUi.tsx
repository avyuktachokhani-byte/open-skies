'use client';

import { useEffect, useLayoutEffect } from 'react';
import { CreditsDialog } from '@/components/credits/CreditsDialog';
import { ControlsHelp } from '@/components/settings/ControlsHelp';
import { SettingsDialog } from '@/components/settings/SettingsDialog';
import { useEngine } from '@/components/shell/EngineContext';
import { Toolbar } from '@/components/toolbar/Toolbar';
import { isTypingTarget } from '@/engine/input/keyboard';
import { flightStore } from '@/state/flightStore';
import { openOverlay, uiStore, useUiStore, type Overlay } from '@/state/uiStore';
import { MainMenu } from './MainMenu';
import { mountGameUi } from './overlayEngine';
import { PauseMenu } from './PauseMenu';

/**
 * The game's menus and in-flight controls around the HUD: the toolbar, the main menu, the
 * pause menu, settings and controls help. Render inside <Game> (it needs the engine).
 *
 * On start it opens the main menu over the running world, with the aircraft held at its
 * default start (see overlayEngine.ts for the URL rule used by the tests).
 */
export function GameUi() {
  const engine = useEngine();
  const overlays = useUiStore((state) => state.overlays);

  // Before the first paint, so neither the HUD nor the toolbar flashes up behind the menu.
  // Mounting again for the same engine (development double mount) keeps the menus as they are;
  // unmounting hands the engine back unpaused (overlayEngine.ts).
  useLayoutEffect(() => {
    if (engine === null) {
      return undefined;
    }
    return mountGameUi(engine, window.location.search, () => {
      const { aircraftId, handlingMode } = flightStore.getState();
      return { aircraftId, handlingMode };
    });
  }, [engine]);

  // Escape in flight opens the pause menu (inside a menu or dialog, Escape closes it instead:
  // those stop the key before it gets here).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || isTypingTarget(event.target)) {
        return;
      }
      const state = uiStore.getState();
      if (state.started && state.overlays.length === 0) {
        event.preventDefault();
        openOverlay({ kind: 'pause' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (engine === null) {
    return null;
  }
  const mainMenuOpen = overlays.some((overlay) => overlay.kind === 'main-menu');
  return (
    <>
      {mainMenuOpen ? null : <Toolbar />}
      {overlays.map((overlay, index) => (
        <OverlayView key={`${index}-${overlay.kind}`} overlay={overlay} active={index === overlays.length - 1} />
      ))}
    </>
  );
}

function OverlayView({ overlay, active }: { overlay: Overlay; active: boolean }) {
  switch (overlay.kind) {
    case 'main-menu':
      return <MainMenu active={active} />;
    case 'pause':
      return <PauseMenu active={active} />;
    case 'settings':
      return <SettingsDialog tab={overlay.tab} active={active} />;
    case 'controls-help':
      return <ControlsHelp active={active} />;
    case 'credits':
      return <CreditsDialog active={active} />;
  }
}
