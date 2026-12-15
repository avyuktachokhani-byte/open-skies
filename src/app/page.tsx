import { EnvironmentPanel } from '@/components/environment/EnvironmentPanel';
import { Hud } from '@/components/hud/Hud';
import { GameUi } from '@/components/menu/GameUi';
import { Multiplayer } from '@/components/multiplayer/Multiplayer';
import { GoAnywhere } from '@/components/search/GoAnywhere';
import { Game } from '@/components/shell/Game';
import { TouchControls } from '@/components/touch/TouchControls';

/**
 * The one page: the game shell with the in-flight UI inside it. Order is paint order within the
 * shell (later children sit above earlier ones at the same z-index): the HUD, then the toolbar,
 * menus and dialogs (GameUi). Other in-flight layers (touch controls, maps, panels) go between
 * the two, or register themselves through the extension points described in GameUi.
 */
export default function Home() {
  return (
    <Game>
      <Hud />
      <GoAnywhere />
      <EnvironmentPanel />
      <Multiplayer />
      <TouchControls />
      <GameUi />
    </Game>
  );
}
