'use client';

import { useRef } from 'react';
import { LandmarkThumbnail } from '@/components/landmarks/LandmarksMenu';
import { useEngine } from '@/components/shell/EngineContext';
import { GlobeIcon, LocateIcon, MapPinIcon } from '@/components/ui/icons';
import { LANDMARK_REGIONS, LANDMARKS, type Landmark, type LandmarkKind, type LandmarkRegion } from '@/data/landmarks';
import { placeFromLandmark } from '@/components/teleport/flyTo';
import { describeApproach } from '@/lib/approach';
import { useSettingsStore } from '@/state/settingsStore';
import { HERE, updateMenuDraft, type FlightPlace, type FlightTarget, type MenuDraft } from '@/state/uiStore';
import { MENU_SLOTS } from './slots';
import styles from './menu.module.css';

const KIND_LABEL: Record<LandmarkKind, string> = {
  structure: 'Landmark',
  natural: 'Natural wonder',
  mixed: 'Landmark in its setting',
};

/** The menu's place for a landmark (its suggested view, when it has one, sets the approach): the same as the teleport dialog's. */
export function landmarkPlace(landmark: Landmark): FlightPlace {
  return placeFromLandmark(landmark);
}

function regionId(region: LandmarkRegion): string {
  return `landmarks-${region.toLowerCase().replace(/[^a-z]+/g, '-')}`;
}

function isSelected(selected: FlightTarget | null, landmark: Landmark): boolean {
  return selected !== null && selected.kind === 'landmark' && selected.id === landmark.id;
}

function formatCoordinates(latDeg: number, lonDeg: number): string {
  const lat = `${Math.abs(latDeg).toFixed(3)}° ${latDeg >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(lonDeg).toFixed(3)}° ${lonDeg >= 0 ? 'E' : 'W'}`;
  return `${lat}, ${lon}`;
}

/**
 * Step 2: where to start. From the top: the search box slot (MENU_SLOTS.LocationSearch, filled
 * by the search feature), "Where I am" once a flight has started, then the 50 landmarks by
 * region. The aircraft starts 3 km out from the place, 600 m above the ground, pointed at it.
 */
export function LocationStep({ draft, started }: { draft: MenuDraft; started: boolean }) {
  const engine = useEngine();
  const listRef = useRef<HTMLDivElement>(null);
  const Search = MENU_SLOTS.LocationSearch;
  const selected = draft.target;
  const select = (target: FlightTarget) => updateMenuDraft({ target });
  // The chosen place's own start distance and height (a landmark's suggested view), else the default.
  const approach = describeApproach(useSettingsStore((state) => state.units), selected !== null && selected.kind !== 'here' ? selected : {});

  const jumpTo = (region: LandmarkRegion) => {
    listRef.current?.querySelector<HTMLElement>(`#${regionId(region)}`)?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  const here = started && engine !== null ? engine.telemetry : null;
  const otherPlace = selected !== null && selected.kind === 'place' ? selected : null;
  const chosenLandmark =
    selected !== null && selected.kind === 'landmark' ? LANDMARKS.find((landmark) => landmark.id === selected.id) : undefined;

  return (
    <div className={styles.locationStep} data-testid="menu-step-location-panel">
      <div className={styles.locationIntro}>
        <h2 className={styles.stepHeading}>Where do you want to fly?</h2>
        <p className={styles.stepHint}>
          You start {approach.distance} from the place, {approach.height} above the ground, heading straight for it.
        </p>
        {chosenLandmark !== undefined ? (
          <p className={styles.chosen} data-testid="location-chosen" aria-live="polite">
            <strong>{chosenLandmark.name}</strong> — {chosenLandmark.description}
          </p>
        ) : null}
      </div>

      {Search !== null ? (
        <div className={styles.searchSlot} data-testid="location-search-slot">
          <Search selected={selected} onSelect={select} />
        </div>
      ) : null}

      {here !== null || otherPlace !== null ? (
        <div className={styles.specialPlaces}>
          {here !== null ? (
            <button
              type="button"
              className={styles.placeCard}
              aria-pressed={selected?.kind === 'here'}
              data-testid="location-here"
              onClick={() => select(HERE)}
            >
              <LocateIcon className={styles.placeIcon} />
              <span className={styles.placeText}>
                <span className={styles.placeName}>Where I am</span>
                <span className={styles.placeDetail}>Keep flying from {formatCoordinates(here.latDeg, here.lonDeg)}</span>
              </span>
            </button>
          ) : null}
          {otherPlace !== null ? (
            <div className={styles.placeCard} data-selected="true" data-testid="location-place">
              <MapPinIcon className={styles.placeIcon} />
              <span className={styles.placeText}>
                <span className={styles.placeName}>{otherPlace.name}</span>
                <span className={styles.placeDetail}>
                  {otherPlace.detail ?? formatCoordinates(otherPlace.latDeg, otherPlace.lonDeg)}
                </span>
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      <nav className={styles.regionJump} aria-label="Jump to a region">
        {LANDMARK_REGIONS.map((region) => (
          <button key={region} type="button" className={styles.regionChip} onClick={() => jumpTo(region)}>
            {region}
          </button>
        ))}
      </nav>

      <div ref={listRef} className={styles.regions}>
        {LANDMARK_REGIONS.map((region) => {
          const landmarks = LANDMARKS.filter((landmark) => landmark.region === region);
          return (
            <section key={region} id={regionId(region)} className={styles.region} aria-labelledby={`${regionId(region)}-title`}>
              <h3 id={`${regionId(region)}-title`} className={styles.regionTitle}>
                <GlobeIcon size={16} />
                {region}
                <span className={styles.regionCount}>{landmarks.length}</span>
              </h3>
              <ul className={styles.landmarkGrid}>
                {landmarks.map((landmark) => (
                  <li key={landmark.id}>
                    <button
                      type="button"
                      className={styles.placeCard}
                      aria-pressed={isSelected(selected, landmark)}
                      data-testid={`landmark-option-${landmark.id}`}
                      title={landmark.description}
                      onClick={() => select(landmarkPlace(landmark))}
                    >
                      <span className={styles.cardThumb} aria-hidden="true">
                        <LandmarkThumbnail landmark={landmark} />
                      </span>
                      <span className={styles.placeText}>
                        <span className={styles.placeName}>{landmark.name}</span>
                        <span className={styles.placeDetail}>
                          {landmark.country} · {KIND_LABEL[landmark.kind]}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
