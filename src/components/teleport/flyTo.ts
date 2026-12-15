/**
 * Flying to a chosen place in flight (teleport dialog, landmarks menu, world map): the owner's
 * rule "3 km out, 600 m above ground, pointed at the target, at a cruise-safe speed", with the
 * geometry of src/lib/approach.ts and the height and speed of the engine's air spawn.
 */
import type { Engine } from '@/engine/Engine';
import type { FlightTelemetry, SpawnResult } from '@/engine/flight/FlightSystem';
import type { SearchResult } from '@/data/gazetteer/search';
import { LANDMARKS_BY_ID, type Landmark, type LandmarkView } from '@/data/landmarks';
import { planApproach } from '@/lib/approach';
import { flightStore } from '@/state/flightStore';
import { uiStore, type FlightPlace } from '@/state/uiStore';

/** The engine methods this needs (an interface, so tests can pass a fake). */
export interface FlyEngine {
  spawn: Engine['spawn'];
  setPaused(paused: boolean): void;
  readonly telemetry: Pick<FlightTelemetry, 'latDeg' | 'lonDeg'>;
}

/** The approach fields of a landmark's suggested view (heading, distance, height; src/lib/approach.ts). */
export function suggestedApproach(view: LandmarkView | undefined): Pick<FlightPlace, 'suggestedHeadingDeg' | 'suggestedDistanceM' | 'suggestedAglM'> {
  return view === undefined ? {} : { suggestedHeadingDeg: view.headingDeg, suggestedDistanceM: view.distanceM, suggestedAglM: view.aglM };
}

/** The menu / teleport place for a search result (a landmark found by search flies in like one picked from the list). */
export function placeFromResult(result: SearchResult): FlightPlace {
  const landmark = result.kind === 'landmark' ? LANDMARKS_BY_ID.get(result.id) : undefined;
  return {
    kind: result.kind === 'landmark' ? 'landmark' : 'place',
    id: result.id,
    name: result.name,
    detail: result.detail,
    latDeg: result.latDeg,
    lonDeg: result.lonDeg,
    ...(result.suggestedHeadingDeg !== undefined ? { suggestedHeadingDeg: result.suggestedHeadingDeg } : {}),
    ...suggestedApproach(landmark?.suggestedView),
  };
}

/** The place for one of the 50 landmarks (its suggested view, when set, gives the approach heading, distance and height). */
export function placeFromLandmark(landmark: Landmark): FlightPlace {
  return {
    kind: 'landmark',
    id: landmark.id,
    name: landmark.name,
    detail: landmark.country,
    latDeg: landmark.latDeg,
    lonDeg: landmark.lonDeg,
    ...suggestedApproach(landmark.suggestedView),
  };
}

/**
 * Places the aircraft for flying to `place`, arriving from the place's suggested direction or
 * else the direction the player is already going (planApproach), and lets the simulation run. Closes the teleport dialog and the map.
 * Resolves once the aircraft has been released at the new place.
 */
export async function flyToPlace(engine: FlyEngine, place: FlightPlace): Promise<SpawnResult> {
  const approach = planApproach(place, { latDeg: engine.telemetry.latDeg, lonDeg: engine.telemetry.lonDeg });
  // spawn() holds the simulation at once, so un-pausing right after cannot move the old aircraft.
  const spawning = engine.spawn({
    latDeg: approach.latDeg,
    lonDeg: approach.lonDeg,
    headingDeg: approach.headingDeg,
    mode: 'air',
    aglM: approach.aglM,
  });
  uiStore.setState({ destination: place.name, destinationApproach: { distanceM: approach.distanceM, aglM: approach.aglM } });
  flightStore.setState({ teleportOpen: false, mapOpen: false });
  engine.setPaused(false);
  try {
    return await spawning;
  } finally {
    if (uiStore.getState().destination === place.name) {
      uiStore.setState({ destination: null, destinationApproach: null });
    }
  }
}
