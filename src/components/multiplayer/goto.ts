/**
 * Carrying out the host's "Everyone go to…" on this player's side, and "Fly to friend".
 *
 * A "go to" uses the same rule as every other way of flying somewhere (owner's spec: 3 km out,
 * 600 m above the ground, pointed at the place; src/lib/approach.ts), arriving from the
 * direction the player is coming from. Before the first flight (still in the main menu) the
 * place becomes the menu's start location instead.
 */
import type { Engine } from '@/engine/Engine';
import type { FlightTelemetry, SpawnResult } from '@/engine/flight/FlightSystem';
import { planApproach } from '@/lib/approach';
import { flightStore } from '@/state/flightStore';
import type { GotoRequest } from '@/state/multiplayerStore';
import { uiStore, updateMenuDraft, type FlightPlace } from '@/state/uiStore';

/** The engine methods this needs (an interface, so the unit tests can pass a fake). */
export interface GotoEngine {
  spawn: Engine['spawn'];
  readonly telemetry: Pick<FlightTelemetry, 'latDeg' | 'lonDeg'>;
}

/** The place a "go to" names. */
export function gotoPlace(request: GotoRequest): FlightPlace {
  return {
    kind: 'place',
    id: `goto-${request.seq}`,
    name: request.label === '' ? `${request.nick}'s choice` : request.label,
    detail: `Sent by ${request.nick}`,
    latDeg: request.latDeg,
    lonDeg: request.lonDeg,
  };
}

/**
 * Flies this player to the place of a "go to" (or, before the first flight, makes it the menu's
 * start location). Resolves with the spawn result, or null when nothing was spawned.
 */
export async function carryOutGoto(engine: GotoEngine, request: GotoRequest): Promise<SpawnResult | null> {
  const place = gotoPlace(request);
  if (!uiStore.getState().started) {
    updateMenuDraft({ target: place });
    return null;
  }
  const approach = planApproach(place, { latDeg: engine.telemetry.latDeg, lonDeg: engine.telemetry.lonDeg });
  const spawning = engine.spawn({
    latDeg: approach.latDeg,
    lonDeg: approach.lonDeg,
    headingDeg: approach.headingDeg,
    mode: 'air',
    aglM: approach.aglM,
  });
  return withDestination(place.name, spawning);
}

/** Shows "Flying to <name>" on the HUD's loading card while `spawning` runs; closes the map and teleport dialog. */
export async function withDestination<T>(name: string, spawning: Promise<T>): Promise<T> {
  uiStore.setState({ destination: name });
  flightStore.setState({ mapOpen: false, teleportOpen: false });
  try {
    return await spawning;
  } finally {
    if (uiStore.getState().destination === name) {
      uiStore.setState({ destination: null });
    }
  }
}
