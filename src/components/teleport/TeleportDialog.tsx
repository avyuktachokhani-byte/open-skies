'use client';

import { useEffect, useRef, useState } from 'react';
import { LandmarksMenu } from '@/components/landmarks/LandmarksMenu';
import { LandmarkIcon, SearchIcon } from '@/components/search/icons';
import { SearchBox } from '@/components/search/SearchBox';
import { useEngine } from '@/components/shell/EngineContext';
import { Dialog, Tabs, tabPanelProps } from '@/components/ui';
import type { Engine } from '@/engine/Engine';
import { describeApproach } from '@/lib/approach';
import { flightStore } from '@/state/flightStore';
import { useSettingsStore } from '@/state/settingsStore';
import type { FlightPlace } from '@/state/uiStore';
import { flyToPlace, placeFromLandmark, placeFromResult } from './flyTo';
import styles from './teleport.module.css';

type TeleportTab = 'search' | 'landmarks';

const TABS = [
  { id: 'search' as const, label: 'Search', icon: <SearchIcon size={18} /> },
  { id: 'landmarks' as const, label: 'Landmarks', icon: <LandmarkIcon size={18} /> },
];

/**
 * While the dialog is open the simulation holds and the keyboard does not fly (like the menus);
 * afterwards the keyboard comes back and the pause state is what it was, unless a place was
 * chosen (then the flight goes on from there).
 */
function useHoldFlight(engine: Engine | null): { release: () => void } {
  const released = useRef(false);
  useEffect(() => {
    if (engine === null) {
      return undefined;
    }
    released.current = false;
    const pausedBefore = engine.paused;
    const keyboardBefore = engine.keyboardEnabled;
    engine.setPaused(true);
    engine.setKeyboardEnabled(false);
    return () => {
      if (engine.disposed) {
        return;
      }
      engine.setKeyboardEnabled(keyboardBefore);
      if (!released.current) {
        engine.setPaused(pausedBefore);
      }
    };
  }, [engine]);
  return {
    release: () => {
      released.current = true;
    },
  };
}

/**
 * "Go anywhere" in flight (T key, toolbar): search for a place, address or coordinates, or pick
 * one of the 50 landmarks. Choosing puts the aircraft 3 km out, 600 m above the ground, pointed
 * at it, at a cruise-safe speed.
 */
export function TeleportDialog() {
  const engine = useEngine();
  const [tab, setTab] = useState<TeleportTab>('search');
  const units = useSettingsStore((state) => state.units);
  const approach = describeApproach(units);
  const hold = useHoldFlight(engine);

  const close = () => flightStore.setState({ teleportOpen: false });
  const fly = (place: FlightPlace) => {
    if (engine === null) {
      return;
    }
    hold.release();
    void flyToPlace(engine, place);
  };

  return (
    <Dialog
      title="Go anywhere"
      onClose={close}
      closeLabel="Close (Esc)"
      size="large"
      testId="teleport-dialog"
      headerExtra={<Tabs label="How to choose" tabs={TABS} selected={tab} onSelect={setTab} idPrefix="teleport" />}
    >
      <p className={styles.hint}>
        You arrive {approach.distance} out, {approach.height} above the ground, heading straight for it.
      </p>
      {tab === 'search' ? (
        <div {...tabPanelProps('teleport', 'search')} className={styles.panel} data-testid="teleport-search">
          <SearchBox autoFocus label="Search for a place, an address or coordinates" onSelect={(result) => fly(placeFromResult(result))} />
        </div>
      ) : (
        <div {...tabPanelProps('teleport', 'landmarks')} className={styles.panel} data-testid="teleport-landmarks">
          <LandmarksMenu idPrefix="teleport-landmarks" onFly={(landmark) => fly(placeFromLandmark(landmark))} />
        </div>
      )}
    </Dialog>
  );
}
