/**
 * Low-frequency world/boot status shared between the Engine (writes with `setState`) and
 * React (reads with `useWorldStore`). High-frequency data never goes through here.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { KeyPresence, WorldMode, WorldNotice } from '@/engine/world/modes';
import type { QualityChoice } from '@/engine/world/quality';

/**
 * Boot pipeline, in order:
 *  idle     nothing started (also the server-rendered state)
 *  engine   downloading the engine code
 *  viewer   creating the WebGL scene
 *  scenery  starting the world mode (keys, root tileset, terrain, imagery)
 *  tiles    waiting for the first view to finish loading
 *  ready    the world is on screen
 */
export type BootStage = 'idle' | 'engine' | 'viewer' | 'scenery' | 'tiles' | 'ready';

export interface WorldState {
  stage: BootStage;
  /** Overall loading progress, 0..1. */
  progress: number;
  /** Active world mode, or null before one has started. */
  mode: WorldMode | null;
  /** Set when the world fell back to a lower mode; explains why in plain language. */
  notice: WorldNotice | null;
  /** Which scenery keys the build was given. */
  keys: KeyPresence;
  /** Graphics quality in effect. `autoLevel` is the automatic controller's notch (0 = full), null for fixed tiers. */
  quality: { choice: QualityChoice; autoLevel: number | null };
  /** Set when the engine stopped because of an unrecoverable error (shown with a retry button). */
  fatalError: string | null;
}

export const INITIAL_WORLD_STATE: WorldState = {
  stage: 'idle',
  progress: 0,
  mode: null,
  notice: null,
  keys: { google: false, ion: false },
  quality: { choice: 'auto', autoLevel: null },
  fatalError: null,
};

export const worldStore = createStore<WorldState>()(() => INITIAL_WORLD_STATE);

/** React hook: `const mode = useWorldStore((s) => s.mode)`. */
export function useWorldStore<T>(selector: (state: WorldState) => T): T {
  return useStore(worldStore, selector);
}
