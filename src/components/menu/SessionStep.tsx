'use client';

import Image from 'next/image';
import { PersonIcon } from '@/components/ui/icons';
import { describeApproach } from '@/lib/approach';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import { useSettingsStore } from '@/state/settingsStore';
import { updateMenuDraft, type FlightTarget, type MenuDraft } from '@/state/uiStore';
import { handlingOption } from './handling';
import { MENU_SLOTS } from './slots';
import styles from './menu.module.css';

/**
 * Step 3: how to fly. "Solo" is built in (the menu's Fly button starts it). Multiplayer adds its
 * modes through MENU_SLOTS.sessionModes (./slots.ts); a selected mode's panel replaces the Fly
 * button with its own controls.
 */
export function SessionStep({ draft, fly }: { draft: MenuDraft; fly: (target?: FlightTarget) => Promise<void> }) {
  const modes = MENU_SLOTS.sessionModes;
  const selectedMode = modes.find((mode) => mode.id === draft.session);
  const aircraft = AIRCRAFT_DATA[draft.aircraftId];
  const handling = handlingOption(draft.handlingMode);
  const approach = describeApproach(useSettingsStore((state) => state.units), draft.target !== null && draft.target.kind !== 'here' ? draft.target : {});
  const place = draft.target === null ? null : draft.target.kind === 'here' ? 'Where I am now' : draft.target.name;

  return (
    <div className={styles.sessionStep} data-testid="menu-step-session-panel">
      <h2 className={styles.stepHeading} id="session-heading">
        Solo or with friends
      </h2>
      <div role="radiogroup" aria-labelledby="session-heading" className={styles.sessionChoices}>
        <button
          type="button"
          role="radio"
          aria-checked={selectedMode === undefined}
          className={styles.sessionCard}
          data-testid="session-option-solo"
          onClick={() => updateMenuDraft({ session: 'solo' })}
        >
          <PersonIcon className={styles.sessionIcon} size={28} />
          <span className={styles.placeText}>
            <span className={styles.placeName}>Solo</span>
            <span className={styles.placeDetail}>Fly on your own. Nothing is sent anywhere.</span>
          </span>
        </button>
        {modes.map((mode) => (
          <button
            key={mode.id}
            type="button"
            role="radio"
            aria-checked={mode.id === draft.session}
            className={styles.sessionCard}
            data-testid={`session-option-${mode.id}`}
            onClick={() => updateMenuDraft({ session: mode.id })}
          >
            <mode.Icon className={styles.sessionIcon} size={28} />
            <span className={styles.placeText}>
              <span className={styles.placeName}>{mode.label}</span>
              <span className={styles.placeDetail}>{mode.description}</span>
            </span>
          </button>
        ))}
      </div>

      {selectedMode !== undefined ? (
        <div className={styles.sessionPanel} data-testid={`session-panel-${selectedMode.id}`}>
          <selectedMode.Panel
            aircraftId={draft.aircraftId}
            handlingMode={draft.handlingMode}
            target={draft.target}
            fly={fly}
          />
        </div>
      ) : null}

      <div className={styles.briefing} data-testid="menu-briefing">
        <Image
          className={styles.briefingThumb}
          src={`/thumbs/aircraft/${draft.aircraftId}.png`}
          alt=""
          width={240}
          height={135}
          unoptimized
          loading="eager"
          draggable={false}
        />
        <dl className={styles.briefingList}>
          <div>
            <dt>Aircraft</dt>
            <dd>{aircraft.name}</dd>
          </div>
          <div>
            <dt>Handling</dt>
            <dd>{handling.label}</dd>
          </div>
          <div>
            <dt>Start</dt>
            <dd>{place === null ? 'No place chosen' : draft.target?.kind === 'here' ? place : `${approach.distance} out from ${place}, ${approach.height} above the ground`}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
