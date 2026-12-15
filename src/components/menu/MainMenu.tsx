'use client';

import { useEffect, useRef } from 'react';
import { useEngine } from '@/components/shell/EngineContext';
import { Button, IconButton, useModal } from '@/components/ui';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, InfoIcon, PlaneIcon, SettingsIcon } from '@/components/ui/icons';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import { closeOverlay, MENU_STEPS, openOverlay, updateMenuDraft, useUiStore, type MenuStep } from '@/state/uiStore';
import { AircraftStep } from './AircraftStep';
import { LocationStep } from './LocationStep';
import { SessionStep } from './SessionStep';
import { MENU_SLOTS } from './slots';
import { startFlight } from './startFlight';
import styles from './menu.module.css';

const STEP_TITLES: Record<MenuStep, string> = {
  aircraft: 'Aircraft',
  location: 'Start location',
  session: 'Solo or room',
};

const HANDLING_NAMES = { assisted: 'Assisted', realistic: 'Realistic' } as const;

/**
 * The main menu: (1) aircraft and handling, (2) start location, (3) solo or room, then Fly.
 * It opens over the running world when the app starts (the aircraft is held meanwhile) and
 * from the pause menu ("Change aircraft", "Change location", "Main menu").
 * Extension points for search and rooms: ./slots.ts.
 */
export function MainMenu({ active }: { active: boolean }) {
  const engine = useEngine();
  const draft = useUiStore((state) => state.menu);
  const started = useUiStore((state) => state.started);
  const panelRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const handlers = useModal(panelRef, { onEscape: started ? closeOverlay : undefined, active });

  const stepIndex = MENU_STEPS.indexOf(draft.step);
  const canLeaveLocation = draft.target !== null;
  const reachable = (step: MenuStep) => step !== 'session' || canLeaveLocation;
  const goTo = (step: MenuStep) => {
    if (reachable(step)) {
      updateMenuDraft({ step });
    }
  };

  // Each step starts at its top.
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [draft.step]);

  const sessionMode = MENU_SLOTS.sessionModes.find((mode) => mode.id === draft.session);
  const fly = async (override?: typeof draft.target) => {
    const target = override ?? draft.target;
    if (engine === null || target === null) {
      return;
    }
    await startFlight(engine, { aircraftId: draft.aircraftId, handlingMode: draft.handlingMode, target });
  };

  const aircraftName = AIRCRAFT_DATA[draft.aircraftId].name;
  const targetName = draft.target === null ? null : draft.target.kind === 'here' ? 'Where I am' : draft.target.name;

  return (
    <div
      className={styles.layer}
      hidden={!active}
      inert={!active}
      onPointerDown={handlers.onPointerDown}
      onWheel={handlers.onWheel}
    >
      <section
        ref={panelRef}
        className={styles.menu}
        role="dialog"
        aria-modal="true"
        aria-labelledby="main-menu-title"
        tabIndex={-1}
        data-testid="main-menu"
        data-step={draft.step}
        onKeyDown={handlers.onKeyDown}
        onKeyUp={handlers.onKeyUp}
      >
        <header className={styles.header}>
          <div className={styles.brand}>
            <PlaneIcon size={22} />
            <h1 id="main-menu-title" className={styles.wordmark}>
              Open Skies
            </h1>
          </div>
          <nav aria-label="Steps" className={styles.steps}>
            <ol className={styles.stepList}>
              {MENU_STEPS.map((step, index) => {
                const done = index < stepIndex;
                return (
                  <li key={step}>
                    <button
                      type="button"
                      className={styles.stepButton}
                      aria-current={step === draft.step ? 'step' : undefined}
                      disabled={!reachable(step)}
                      data-done={done}
                      data-testid={`menu-step-${step}`}
                      onClick={() => goTo(step)}
                    >
                      <span className={styles.stepNumber} aria-hidden="true">
                        {done ? <CheckIcon size={14} /> : index + 1}
                      </span>
                      <span className={styles.stepLabel}>{STEP_TITLES[step]}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
          <div className={styles.headerActions}>
            <IconButton
              plain
              label="Settings"
              icon={<SettingsIcon />}
              data-testid="menu-settings"
              onClick={() => openOverlay({ kind: 'settings', tab: 'graphics' })}
            />
            <IconButton
              plain
              label="About and credits"
              icon={<InfoIcon />}
              data-testid="menu-credits"
              onClick={() => openOverlay({ kind: 'credits' })}
            />
            {started ? (
              <IconButton plain label="Close the menu" icon={<CloseIcon />} data-testid="menu-close" onClick={closeOverlay} />
            ) : null}
          </div>
        </header>

        <div ref={bodyRef} className={styles.body}>
          {draft.step === 'aircraft' ? <AircraftStep draft={draft} /> : null}
          {draft.step === 'location' ? <LocationStep draft={draft} started={started} /> : null}
          {draft.step === 'session' ? <SessionStep draft={draft} fly={fly} /> : null}
        </div>

        <footer className={styles.footer}>
          <p className={styles.summary} data-testid="menu-summary">
            <span>{aircraftName}</span>
            <span className={styles.summaryDot} aria-hidden="true">
              ·
            </span>
            <span>{HANDLING_NAMES[draft.handlingMode]}</span>
            <span className={styles.summaryDot} aria-hidden="true">
              ·
            </span>
            <span className={targetName === null ? styles.summaryMissing : undefined}>{targetName ?? 'No place chosen yet'}</span>
          </p>
          <div className={styles.footerButtons}>
            {stepIndex > 0 ? (
              <Button icon={<ChevronLeftIcon />} data-testid="menu-back" onClick={() => goTo(MENU_STEPS[stepIndex - 1])}>
                Back
              </Button>
            ) : null}
            {draft.step !== 'session' ? (
              <Button
                variant="primary"
                data-testid="menu-next"
                disabled={draft.step === 'location' && !canLeaveLocation}
                onClick={() => goTo(MENU_STEPS[stepIndex + 1])}
              >
                {draft.step === 'location' && !canLeaveLocation ? 'Choose a place' : 'Next'}
                <ChevronRightIcon />
              </Button>
            ) : sessionMode === undefined ? (
              <Button
                variant="primary"
                size="large"
                icon={<PlaneIcon />}
                data-testid="menu-fly"
                disabled={engine === null || draft.target === null}
                onClick={() => void fly()}
              >
                Fly
              </Button>
            ) : null}
          </div>
        </footer>
      </section>
    </div>
  );
}
