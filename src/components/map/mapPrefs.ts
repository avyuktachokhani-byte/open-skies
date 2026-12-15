/**
 * The minimap's own settings, kept in localStorage: orientation, range and whether it is shown.
 * (Player settings proper live in src/state/settingsStore.ts; these are view state.)
 */
import { useStore } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { createStore } from 'zustand/vanilla';

/** Minimap ranges: ground distance from the centre to the edge, metres. */
export const MINIMAP_RANGES_M: readonly number[] = [2_000, 5_000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000];
export const DEFAULT_RANGE_INDEX = 3;

export type MinimapOrientation = 'north-up' | 'track-up';

export interface MapPrefs {
  orientation: MinimapOrientation;
  rangeIndex: number;
  /** false: the minimap is folded away to a small button. */
  minimapShown: boolean;
}

export const DEFAULT_MAP_PREFS: MapPrefs = { orientation: 'north-up', rangeIndex: DEFAULT_RANGE_INDEX, minimapShown: true };

export function sanitizeMapPrefs(value: unknown): MapPrefs {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof MapPrefs, unknown>>;
  const index = Number(raw.rangeIndex);
  return {
    orientation: raw.orientation === 'track-up' ? 'track-up' : 'north-up',
    rangeIndex: Number.isInteger(index) && index >= 0 && index < MINIMAP_RANGES_M.length ? index : DEFAULT_RANGE_INDEX,
    minimapShown: raw.minimapShown !== false,
  };
}

export const mapPrefsStore = createStore<MapPrefs>()(
  persist(() => DEFAULT_MAP_PREFS, {
    name: 'open-skies.map',
    version: 1,
    storage: createJSONStorage(() => localStorage),
    merge: (persisted, current) => ({ ...current, ...sanitizeMapPrefs(persisted) }),
  }),
);

export function useMapPrefs<T>(selector: (prefs: MapPrefs) => T): T {
  return useStore(mapPrefsStore, selector);
}

export function updateMapPrefs(patch: Partial<MapPrefs>): void {
  mapPrefsStore.setState((prefs) => sanitizeMapPrefs({ ...prefs, ...patch }));
}
