/**
 * Time of day and weather for the UI (the Time & weather panel and its wind readout). The
 * engine's sky system writes it twice a second and whenever the time is set
 * (src/engine/world/sky/SkySystem.ts); React reads it with `useEnvironmentStore`. To CHANGE the time or the weather call the engine
 * (`engine.sky.setRealTime`, `engine.sky.setLocalTime`, `engine.weather.setPreset`), not this store.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { WeatherPresetId } from '@/engine/world/weather/presets';

export interface EnvironmentState {
  /** True: the world shows the real current instant. False: the time the player chose. */
  realTime: boolean;
  /** The world clock, Unix ms (UTC). Updated about twice a second. */
  timeMs: number;
  /** Local (mean solar) calendar date at the aircraft, 'YYYY-MM-DD'. */
  localDate: string;
  /** Local time of day at the aircraft, minutes after midnight (0..1439). */
  localMinutes: number;
  /** Offset of that local time from UTC, minutes. */
  utcOffsetMinutes: number;
  /**
   * How local time is told, for the panel: "Solar time at 2.3° E" (mean solar time from the
   * aircraft's longitude; the game has no time-zone data).
   */
  timeBasisLabel: string;
  /** Sun above the aircraft's horizon, degrees (refraction included). */
  sunElevationDeg: number;
  /** Today's local sunrise and sunset, minutes after local midnight; null in polar day / night. */
  sunriseMinutes: number | null;
  sunsetMinutes: number | null;
  weather: WeatherPresetId;
  /** Wind at the aircraft (mean + gusts): direction it blows FROM, degrees true, and speed, m/s. */
  windFromDeg: number;
  windSpeedMs: number;
  /** Visibility at the camera, metres (inside cloud: a few tens of metres). */
  visibilityM: number;
  /** The camera is inside cloud. */
  inCloud: boolean;
  /** Whether the Time & weather panel is open (UI-only). */
  panelOpen: boolean;
}

export const INITIAL_ENVIRONMENT_STATE: EnvironmentState = {
  realTime: true,
  timeMs: 0,
  localDate: '1970-01-01',
  localMinutes: 0,
  utcOffsetMinutes: 0,
  timeBasisLabel: '',
  sunElevationDeg: 0,
  sunriseMinutes: null,
  sunsetMinutes: null,
  weather: 'clear',
  windFromDeg: 0,
  windSpeedMs: 0,
  visibilityM: 0,
  inCloud: false,
  panelOpen: false,
};

export const environmentStore = createStore<EnvironmentState>()(() => INITIAL_ENVIRONMENT_STATE);

/** React hook: `const weather = useEnvironmentStore((s) => s.weather)`. */
export function useEnvironmentStore<T>(selector: (state: EnvironmentState) => T): T {
  return useStore(environmentStore, selector);
}
