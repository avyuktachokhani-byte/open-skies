/**
 * "Fly": applies the menu's choices to the engine and places the aircraft (owner's rule:
 * 3 km out, 600 m above ground, pointed at the target, at a cruise-safe speed; the geometry is
 * src/lib/approach.ts, the height and speed are the engine's spawn).
 */
import type { Engine } from '@/engine/Engine';
import type { FlightTelemetry, SpawnResult } from '@/engine/flight/FlightSystem';
import { planApproach } from '@/lib/approach';
import type { AircraftId, HandlingMode } from '@/sim/types';
import { updateSettings } from '@/state/settingsStore';
import { closeAllOverlays, uiStore, type FlightTarget } from '@/state/uiStore';

/** The engine methods "Fly" needs (an interface, so the unit tests can pass a fake). */
export interface FlightStarter {
  applySettings: Engine['applySettings'];
  spawn: Engine['spawn'];
  readonly telemetry: Pick<FlightTelemetry, 'latDeg' | 'lonDeg'>;
}

export interface FlightChoice {
  aircraftId: AircraftId;
  handlingMode: HandlingMode;
  target: FlightTarget;
}

/**
 * Starts (or restarts) the flight. Resolves with the spawn result once the aircraft has been
 * placed, or null when it stays where it is ("Where I am").
 */
export async function startFlight(engine: FlightStarter, choice: FlightChoice): Promise<SpawnResult | null> {
  const { aircraftId, handlingMode, target } = choice;
  // Saved for next time; Game.tsx forwards setting changes to the engine as well, and
  // applySettings ignores values already in effect, so this is applied once either way.
  updateSettings({ aircraft: aircraftId, handlingMode });
  engine.applySettings({ aircraft: aircraftId, handlingMode });

  // Before the first flight the aircraft has only been parked at the default start, which
  // says nothing about where the player is coming from.
  const flying = uiStore.getState().started;
  const from = flying ? { latDeg: engine.telemetry.latDeg, lonDeg: engine.telemetry.lonDeg } : null;
  uiStore.setState({ started: true });

  if (target.kind === 'here') {
    closeAllOverlays(true);
    return null;
  }

  const approach = planApproach(target, from);
  // spawn() holds the simulation at once, so un-pausing right after cannot move the old aircraft.
  const spawning = engine.spawn({
    latDeg: approach.latDeg,
    lonDeg: approach.lonDeg,
    headingDeg: approach.headingDeg,
    mode: 'air',
    aglM: approach.aglM,
  });
  uiStore.setState({ destination: target.name, destinationApproach: { distanceM: approach.distanceM, aglM: approach.aglM } });
  closeAllOverlays(true);
  try {
    return await spawning;
  } finally {
    if (uiStore.getState().destination === target.name) {
      uiStore.setState({ destination: null, destinationApproach: null });
    }
  }
}
