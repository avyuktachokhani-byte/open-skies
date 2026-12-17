'use client';

import { useRef, type ReactNode } from 'react';
import { Dialog } from '@/components/ui';
import { ATTRIBUTION_LIST, type Attribution } from '@/data/attributions';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import { GAZETTEER_CREDIT_LIST } from '@/data/gazetteer/credits';
import { LANDMARK_MODELS, LANDMARK_MODEL_IDS } from '@/data/landmarkModels';
import { LANDMARK_MODEL_SOURCES } from '@/data/landmarkModelSources';
import { LANDMARKS, LANDMARKS_BY_ID } from '@/data/landmarks';
import { AIRCRAFT_COCKPIT_CREDITS, AIRCRAFT_MODEL_CREDITS, OWN_COCKPIT_NOTICE, OWN_MODEL_NOTICE } from '@/data/modelCredits';
import type { AircraftId } from '@/sim/types';
import { closeOverlay } from '@/state/uiStore';
import { CREDITS_SECTIONS, LANDMARK_MODEL_NOTICE, SOFTWARE_CREDITS, TIME_ZONE_CREDITS, type CreditsSectionId } from './creditsText';
import styles from './credits.module.css';

const AIRCRAFT_IDS = Object.keys(AIRCRAFT_MODEL_CREDITS) as AircraftId[];

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className={styles.link} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

function Section({ id, children }: { id: CreditsSectionId; children: ReactNode }) {
  return (
    <section id={`credits-${id}`} className={styles.section} aria-labelledby={`credits-${id}-title`} data-testid={`about-${id}`}>
      <h3 id={`credits-${id}-title`} className={styles.sectionTitle}>
        {CREDITS_SECTIONS[id]}
      </h3>
      {children}
    </section>
  );
}

function WorldSource({ source }: { source: Attribution }) {
  return (
    <li className={styles.entry} data-testid="about-world-source">
      <p className={styles.entryName}>
        <ExternalLink href={source.url}>{source.name}</ExternalLink>
      </p>
      <p className={styles.entryText}>{source.use}</p>
      <p className={styles.licence}>
        Licence: {source.licence} · <ExternalLink href={source.termsUrl}>terms</ExternalLink>
      </p>
      <p className={styles.required}>{source.requiredText}</p>
      {source.sources !== undefined ? (
        <ul className={styles.subList}>
          {source.sources.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * About & credits (main menu header, pause menu): what the game is, and every data source,
 * model and library it is made from with its licence. Reads the same records the attribution
 * line uses (src/data/attributions.ts, src/data/gazetteer/credits.ts, src/data/modelCredits.ts,
 * the landmark model manifest), so it lists whatever is actually shipped.
 */
export function CreditsDialog({ active }: { active: boolean }) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const jumpTo = (id: CreditsSectionId) => {
    bodyRef.current?.querySelector<HTMLElement>(`#credits-${id}`)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  };
  const naturalLandmarks = LANDMARKS.filter((landmark) => !(landmark.id in LANDMARK_MODELS));

  return (
    <Dialog title="About & credits" onClose={closeOverlay} active={active} size="large" testId="about-credits">
      <div ref={bodyRef} className={styles.body}>
        <nav className={styles.jump} aria-label="Credits sections">
          {(Object.keys(CREDITS_SECTIONS) as CreditsSectionId[]).map((id) => (
            <button key={id} type="button" className={styles.jumpChip} onClick={() => jumpTo(id)}>
              {CREDITS_SECTIONS[id]}
            </button>
          ))}
        </nav>

        <Section id="about">
          <p className={styles.lead}>
            Open Skies is a flight simulator in the browser: ten real aircraft, five civil types and five fighter jets,
            with their published performance, flown
            anywhere on Earth over real terrain, satellite imagery and OpenStreetMap buildings, alone or with friends.
            The world is assembled from open data that needs no keys or accounts; the aircraft, their cockpits and the
            landmark models are our own work. Everything below is what it is made from, with each licence.
          </p>
        </Section>

        <Section id="world">
          <ul className={styles.list}>
            {ATTRIBUTION_LIST.map((source) => (
              <WorldSource key={source.name} source={source} />
            ))}
          </ul>
        </Section>

        <Section id="places">
          <ul className={styles.list}>
            {GAZETTEER_CREDIT_LIST.map((credit) => (
              <li key={credit.name} className={styles.entry} data-testid="about-place-source">
                <p className={styles.entryName}>
                  <ExternalLink href={credit.sourceUrl}>{credit.name}</ExternalLink>
                </p>
                <p className={styles.entryText}>{credit.usedFor}</p>
                <p className={styles.licence}>
                  Licence: <ExternalLink href={credit.licenceUrl}>{credit.licence}</ExternalLink>
                </p>
              </li>
            ))}
            {TIME_ZONE_CREDITS.map((credit) => (
              <li key={credit.name} className={styles.entry} data-testid="about-time-zone-source">
                <p className={styles.entryName}>
                  <ExternalLink href={credit.url}>{credit.name}</ExternalLink>
                </p>
                <p className={styles.entryText}>{credit.use}</p>
                <p className={styles.licence}>Licence: {credit.licence}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="aircraft">
          <p className={styles.notice}>{OWN_MODEL_NOTICE}</p>
          <p className={styles.notice}>{OWN_COCKPIT_NOTICE}</p>
          <ul className={styles.list}>
            {AIRCRAFT_IDS.map((id) => (
              <li key={id} className={styles.entry} data-testid={`about-aircraft-${id}`}>
                <p className={styles.entryName}>{AIRCRAFT_DATA[id].name}</p>
                <p className={styles.entryText}>{AIRCRAFT_MODEL_CREDITS[id].statement}</p>
                <p className={styles.entryText}>{AIRCRAFT_COCKPIT_CREDITS[id]}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="landmarks">
          <p className={styles.notice}>{LANDMARK_MODEL_NOTICE}</p>
          <ul className={styles.list}>
            {LANDMARK_MODEL_IDS.map((id) => {
              const landmark = LANDMARKS_BY_ID.get(id);
              const sources = LANDMARK_MODEL_SOURCES[id] ?? [];
              return (
                <li key={id} className={styles.entry} data-testid="about-landmark-model" data-landmark={id}>
                  <p className={styles.entryName}>{landmark?.name ?? id}</p>
                  <p className={styles.entryText}>
                    Modelled by Open Skies ({LANDMARK_MODELS[id].triangles.toLocaleString('en-US')} triangles)
                    {sources.length > 0 ? '. Sources:' : '.'}
                  </p>
                  {sources.length > 0 && (
                    <ul className={styles.subList}>
                      {sources.map((source) => (
                        <li key={source.url + source.label}>
                          <ExternalLink href={source.url}>{source.label}</ExternalLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          <p className={styles.notice} data-testid="about-natural-landmarks">
            The other {naturalLandmarks.length} landmarks are shown as the real terrain, imagery and OpenStreetMap
            buildings above. The landmark pictures in the menus are rendered by the game from that same scenery and our
            own models: no third-party photographs are used.
          </p>
        </Section>

        <Section id="software">
          <ul className={styles.list}>
            {SOFTWARE_CREDITS.map((credit) => (
              <li key={credit.name} className={styles.softwareRow} data-testid="about-software-item">
                <ExternalLink href={credit.url}>{credit.name}</ExternalLink>
                <span className={styles.licence}>{credit.licence}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </Dialog>
  );
}
