/**
 * Low-frequency flight state shared between the Engine (writes with `setState`) and React
 * (reads with `useFlightStore`). Anything that changes every frame (speed, altitude, attitude)
 * is NOT here: components read `engine.telemetry` inside `useTelemetry`.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { AircraftId, CrashReason, HandlingMode } from '@/sim/types';

export type ViewMode = 'external' | 'cockpit';

/**
 * Where a spawn / teleport / reset stands:
 *  idle     no aircraft has been placed yet
 *  loading  waiting for the ground data around the spawn point; the simulation is held
 *  ready    the aircraft is flying (or standing on the ground)
 */
export type SpawnPhase = 'idle' | 'loading' | 'ready';

export interface SpawnStatus {
  phase: SpawnPhase;
  /** Share of the spawn area whose ground heights have arrived, 0..1. */
  progress: number;
  /**
   * True when the ground data did not arrive in time and the aircraft was released anyway,
   * in the air, at an estimated height (the HUD says so).
   */
  estimated: boolean;
}

export type ModelStatus = 'loading' | 'ready' | 'failed';

export interface FlightState {
  aircraftId: AircraftId;
  /** The exterior 3D model of the current aircraft. */
  modelStatus: ModelStatus;
  handlingMode: HandlingMode;
  view: ViewMode;
  paused: boolean;
  spawn: SpawnStatus;
  /** Why the aircraft crashed, while the crash overlay is up (until the respawn); else null. */
  crash: CrashReason | null;
  /** Crashes since the engine started. */
  crashCount: number;
  /** The player asked for the map (M). The map itself arrives in a later phase. */
  mapOpen: boolean;
  /** The player asked for the teleport dialog (T). The dialog arrives in a later phase. */
  teleportOpen: boolean;
}

export const INITIAL_FLIGHT_STATE: FlightState = {
  aircraftId: 'c172s',
  modelStatus: 'loading',
  handlingMode: 'assisted',
  view: 'external',
  paused: false,
  spawn: { phase: 'idle', progress: 0, estimated: false },
  crash: null,
  crashCount: 0,
  mapOpen: false,
  teleportOpen: false,
};

export const flightStore = createStore<FlightState>()(() => INITIAL_FLIGHT_STATE);

/** React hook: `const view = useFlightStore((s) => s.view)`. */
export function useFlightStore<T>(selector: (state: FlightState) => T): T {
  return useStore(flightStore, selector);
}
