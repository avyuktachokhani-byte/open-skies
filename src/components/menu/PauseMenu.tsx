'use client';

import { useRef } from 'react';
import { useKeyLabel } from '@/components/settings/useKeyLabel';
import { Button, Dialog, useKeyboardHints } from '@/components/ui';
import { HelpIcon, HomeIcon, InfoIcon, MapPinIcon, PlaneIcon, PlayIcon, SettingsIcon } from '@/components/ui/icons';
import { flightStore } from '@/state/flightStore';
import { closeAllOverlays, openMainMenu, openOverlay, type MenuStep } from '@/state/uiStore';
import styles from './menu.module.css';

function openMenu(step: MenuStep, keepPosition: boolean): void {
  const { aircraftId, handlingMode } = flightStore.getState();
  openMainMenu(step, { aircraftId, handlingMode }, { keepPosition });
}

/** In flight, Escape or the toolbar's menu button: the simulation is paused while it is open. */
export function PauseMenu({ active }: { active: boolean }) {
  const resumeRef = useRef<HTMLButtonElement>(null);
  const pauseKey = useKeyLabel('pause');
  const keyHints = useKeyboardHints();
  const resume = () => closeAllOverlays(true);

  return (
    <Dialog
      title="Paused"
      size="small"
      onClose={resume}
      closeLabel="Resume flying"
      initialFocus={resumeRef}
      active={active}
      testId="pause-menu"
    >
      <ul className={styles.pauseList}>
        <li>
          <Button ref={resumeRef} variant="primary" size="large" block icon={<PlayIcon />} data-testid="pause-resume" onClick={resume}>
            Resume
          </Button>
        </li>
        <li>
          <Button block alignStart icon={<PlaneIcon />} data-testid="pause-change-aircraft" onClick={() => openMenu('aircraft', true)}>
            Change aircraft
          </Button>
        </li>
        <li>
          <Button block alignStart icon={<MapPinIcon />} data-testid="pause-change-location" onClick={() => openMenu('location', false)}>
            Change location
          </Button>
        </li>
        <li>
          <Button
            block
            alignStart
            icon={<SettingsIcon />}
            data-testid="pause-settings"
            onClick={() => openOverlay({ kind: 'settings', tab: 'graphics' })}
          >
            Settings
          </Button>
        </li>
        <li>
          <Button block alignStart icon={<HelpIcon />} data-testid="pause-controls-help" onClick={() => openOverlay({ kind: 'controls-help' })}>
            Controls help
          </Button>
        </li>
        <li>
          <Button block alignStart icon={<HomeIcon />} data-testid="pause-main-menu" onClick={() => openMenu('aircraft', false)}>
            Main menu
          </Button>
        </li>
        <li>
          <Button block alignStart icon={<InfoIcon />} data-testid="pause-credits" onClick={() => openOverlay({ kind: 'credits' })}>
            About &amp; credits
          </Button>
        </li>
      </ul>
      {keyHints ? (
        <p className={styles.pauseHint} data-testid="pause-key-hint">
          Esc resumes{pauseKey !== undefined ? ` · ${pauseKey} pauses without this menu` : ''}
        </p>
      ) : null}
    </Dialog>
  );
}
