'use client';

import { useMemo } from 'react';
import { HudPlaceName } from '@/components/hud/HudPlaceName';
import { useTelemetry } from '@/components/hud/useTelemetry';
import { useEngine } from '@/components/shell/EngineContext';
import { LANDMARK_MODELS } from '@/data/landmarkModels';
import { LANDMARKS } from '@/data/landmarks';
import { useSettingsStore } from '@/state/settingsStore';
import { useClientGazetteer } from './clientGazetteer';
import { placeNameAt } from './placeName';

/** Position samples per second (the brief: "a few times a second at most"). */
const SAMPLE_HZ = 3;
/** Positions are rounded to this many degrees (about 50 m), so tiny moves do not recompute. */
const STEP_DEG = 0.0005;

interface Position {
  latDeg: number;
  lonDeg: number;
}

const samePosition = (previous: Position | null, next: Position) =>
  previous !== null && previous.latDeg === next.latDeg && previous.lonDeg === next.lonDeg;

const modelRadius = (id: string) => LANDMARK_MODELS[id]?.boundingRadiusM;

/**
 * HUD_SLOTS.PlaceName: the name of the place under the aircraft, from our own gazetteer and the
 * landmarks (./placeName.ts). Never touches the network beyond the one-off gazetteer file.
 */
export function PlaceNameHud() {
  const engine = useEngine();
  const units = useSettingsStore((state) => state.units);
  const { gazetteer } = useClientGazetteer();
  const position = useTelemetry(
    engine,
    (e): Position => ({
      latDeg: Math.round(e.telemetry.latDeg / STEP_DEG) * STEP_DEG,
      lonDeg: Math.round(e.telemetry.lonDeg / STEP_DEG) * STEP_DEG,
    }),
    { hz: SAMPLE_HZ, equal: samePosition },
  );
  const place = useMemo(
    () =>
      position === null
        ? null
        : placeNameAt(
            { landmarks: LANDMARKS, landmarkRadiusM: modelRadius, cities: gazetteer?.cities ?? null, airports: gazetteer?.airports ?? null },
            position.latDeg,
            position.lonDeg,
            units,
          ),
    [position, gazetteer, units],
  );
  if (place === null) {
    return null;
  }
  return <HudPlaceName name={place.name} detail={place.detail} />;
}
