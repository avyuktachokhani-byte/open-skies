'use client';

import Image from 'next/image';
import { Segmented } from '@/components/ui';
import { useSettingsStore } from '@/state/settingsStore';
import { updateMenuDraft, type MenuDraft } from '@/state/uiStore';
import { CIVIL_AIRCRAFT_IDS, FIGHTER_IDS, type AircraftId } from '@/sim/types';
import { aircraftInfo } from './aircraftInfo';
import { HANDLING_OPTIONS, handlingOption } from './handling';
import styles from './menu.module.css';

/** Thumbnail size in CSS pixels (the PNGs are rendered at 2x for sharp screens). */
const THUMB_WIDTH = 240;
const THUMB_HEIGHT = 135;

const GROUPS: readonly { id: 'civil' | 'fighter'; title: string; ids: readonly AircraftId[] }[] = [
  { id: 'civil', title: 'Civil', ids: CIVIL_AIRCRAFT_IDS },
  { id: 'fighter', title: 'Fighter jets', ids: FIGHTER_IDS },
];

/** The fighters are real types: say plainly that the project has nothing to do with their makers. */
export const FIGHTER_DISCLAIMER =
  'Open Skies is not affiliated with, endorsed by or sponsored by Lockheed Martin, Boeing, Eurofighter, Sukhoi or the engine makers (General Electric, Pratt & Whitney, Eurojet, UEC-Saturn). The names identify the real aircraft that the models and flight dynamics are based on.';

/** Step 1: the aircraft (civil types and fighter jets) with our model's picture and the real published figures, and the handling mode. */
export function AircraftStep({ draft }: { draft: MenuDraft }) {
  const units = useSettingsStore((state) => state.units);
  const selected = aircraftInfo(draft.aircraftId, units);
  const handling = handlingOption(draft.handlingMode);

  return (
    <div className={styles.aircraftStep} data-testid="menu-step-aircraft-panel">
      <div className={styles.aircraftList}>
        <h2 className={styles.stepHeading} id="aircraft-heading">
          Choose your aircraft
        </h2>
        {GROUPS.map((group) => (
          <section key={group.id} className={styles.aircraftGroup} data-testid={`aircraft-group-${group.id}`}>
            <h3 className={styles.aircraftGroupHeading} id={`aircraft-group-${group.id}`}>
              {group.title}
            </h3>
            <div role="radiogroup" aria-labelledby={`aircraft-heading aircraft-group-${group.id}`} className={styles.aircraftCards}>
              {group.ids.map((id) => {
                const info = aircraftInfo(id, units);
                const checked = id === draft.aircraftId;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    className={styles.aircraftCard}
                    data-testid={`aircraft-option-${id}`}
                    onClick={() => updateMenuDraft({ aircraftId: id })}
                  >
                    <Image
                      className={styles.aircraftThumb}
                      src={info.thumbnail}
                      alt=""
                      width={THUMB_WIDTH}
                      height={THUMB_HEIGHT}
                      unoptimized
                      draggable={false}
                    />
                    <span className={styles.aircraftText}>
                      <span className={styles.aircraftName}>{info.name}</span>
                      <span className={styles.aircraftCategory}>{info.category}</span>
                      <span className={styles.aircraftHeadline}>
                        {info.headline.map((row) => (
                          <span key={row.id}>
                            <span className={styles.headlineLabel}>{row.label}</span> {row.value}
                          </span>
                        ))}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            {group.id === 'fighter' ? (
              <p className={styles.aircraftDisclaimer} data-testid="fighter-disclaimer">
                {FIGHTER_DISCLAIMER}
              </p>
            ) : null}
          </section>
        ))}
        <div className={styles.handling}>
          <Segmented
            label="Handling"
            options={HANDLING_OPTIONS}
            value={draft.handlingMode}
            testId="handling-mode"
            onChange={(handlingMode) => updateMenuDraft({ handlingMode })}
          />
          <p className={styles.handlingExplanation} data-testid="handling-explanation">
            {handling.explanation}
          </p>
        </div>
      </div>

      <div className={styles.aircraftDetails} data-testid="aircraft-details" data-aircraft={selected.id}>
        <Image
          className={styles.detailThumb}
          src={selected.thumbnail}
          alt={`Our 3D model of the ${selected.name}`}
          width={THUMB_WIDTH * 2}
          height={THUMB_HEIGHT * 2}
          unoptimized
          loading="eager"
          draggable={false}
        />
        <h3 className={styles.detailName}>{selected.name}</h3>
        <p className={styles.detailMaker}>
          {selected.manufacturer} · {selected.category}
        </p>
        <dl className={styles.specTable}>
          {selected.specs.map((row) => (
            <div key={row.id} className={styles.specRow} data-testid={`spec-${row.id}`}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
        <details className={styles.sources}>
          <summary>Published figures: {selected.sources.length} sources</summary>
          <ul>
            {selected.sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer noopener">
                  {source.label}
                </a>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}
