'use client';

import Image from 'next/image';
import { Segmented } from '@/components/ui';
import { useSettingsStore } from '@/state/settingsStore';
import { updateMenuDraft, type MenuDraft } from '@/state/uiStore';
import { AIRCRAFT_IDS } from '@/sim/types';
import { aircraftInfo } from './aircraftInfo';
import { HANDLING_OPTIONS, handlingOption } from './handling';
import styles from './menu.module.css';

/** Thumbnail size in CSS pixels (the PNGs are rendered at 2x for sharp screens). */
const THUMB_WIDTH = 240;
const THUMB_HEIGHT = 135;


/** Step 1: the five aircraft with our model's picture and the real published figures, and the handling mode. */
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
        <div role="radiogroup" aria-labelledby="aircraft-heading" className={styles.aircraftCards}>
          {AIRCRAFT_IDS.map((id) => {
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
