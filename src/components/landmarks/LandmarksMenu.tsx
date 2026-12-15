'use client';

import { useRef } from 'react';
import { GlobeIcon } from '@/components/ui/icons';
import { LANDMARK_REGIONS, LANDMARKS, type Landmark, type LandmarkKind, type LandmarkRegion } from '@/data/landmarks';
import { LandmarkIcon } from '@/components/search/icons';
import { LANDMARK_THUMBS } from './thumbs';
import styles from './landmarks.module.css';

const HAS_THUMBS = Object.keys(LANDMARK_THUMBS).length > 0;

const KIND_LABEL: Record<LandmarkKind, string> = {
  structure: 'Landmark',
  natural: 'Natural wonder',
  mixed: 'Landmark in its setting',
};

function regionAnchor(prefix: string, region: LandmarkRegion): string {
  return `${prefix}-${region.toLowerCase().replace(/[^a-z]+/g, '-')}`;
}

/** The picture of a landmark that we rendered, or a plain tile saying there is none yet. */
export function LandmarkThumbnail({ landmark }: { landmark: Landmark }) {
  const thumb = LANDMARK_THUMBS[landmark.id];
  if (thumb === undefined) {
    return (
      <span className={styles.noThumb} data-testid="landmark-thumb-missing">
        <LandmarkIcon size={28} />
        <span>No picture yet</span>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny static JPEGs; next/image adds nothing here.
    <img
      className={styles.thumb}
      src={thumb.url}
      width={thumb.width}
      height={thumb.height}
      alt=""
      loading="lazy"
      decoding="async"
      data-testid="landmark-thumb"
    />
  );
}

export interface LandmarksMenuProps {
  /** One tap on a landmark: fly there. */
  onFly: (landmark: Landmark) => void;
  /** Prefix for the region anchors (several menus can be on one page). */
  idPrefix: string;
}

/**
 * The owner's 50 landmarks by region (owner's spec: "Landmarks menu of the 50 places with
 * thumbnails and one-tap fly-there"). Each card is one button: tapping it flies there.
 * Thumbnails are rendered by us from our own scenery and models (scripts/render-landmark-thumbs.ts).
 */
export function LandmarksMenu({ onFly, idPrefix }: LandmarksMenuProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const jumpTo = (region: LandmarkRegion) => {
    listRef.current?.querySelector<HTMLElement>(`#${regionAnchor(idPrefix, region)}`)?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  return (
    <div className={styles.menu} data-testid="landmarks-menu">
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
          const anchor = regionAnchor(idPrefix, region);
          return (
            <section key={region} id={anchor} className={styles.region} aria-labelledby={`${anchor}-title`}>
              <h3 id={`${anchor}-title`} className={styles.regionTitle}>
                <GlobeIcon size={16} />
                {region}
                <span className={styles.regionCount}>{landmarks.length}</span>
              </h3>
              <ul className={styles.grid}>
                {landmarks.map((landmark) => (
                  <li key={landmark.id}>
                    <button
                      type="button"
                      className={styles.card}
                      data-testid={`landmark-fly-${landmark.id}`}
                      aria-label={`Fly to ${landmark.name}, ${landmark.country}`}
                      title={landmark.description}
                      onClick={() => onFly(landmark)}
                    >
                      <LandmarkThumbnail landmark={landmark} />
                      <span className={styles.cardText}>
                        <span className={styles.cardName}>{landmark.name}</span>
                        <span className={styles.cardDetail}>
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
        {HAS_THUMBS ? (
          <p className={styles.credits} data-testid="landmark-thumbs-credits">
            Pictures rendered in Open Skies from its own scenery and models: satellite imagery EOxCloudless 2016 by EOX IT Services GmbH
            (CC BY 4.0, contains modified Copernicus Sentinel data 2016 &amp; 2017); buildings OpenFreeMap © OpenMapTiles, data from
            OpenStreetMap (ODbL). Terrain and full credits under “Data attribution”.
          </p>
        ) : null}
      </div>
    </div>
  );
}
