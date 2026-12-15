/**
 * The environment part of the test hook: `window.__openSkies.environment` (only with ?e2e=1).
 * Time of day, weather, wind, the sound engine and a brightness probe, for
 * tests/e2e/environment.spec.ts.
 */
import type { AudioStatus, AudioSystem } from '../../audio/AudioSystem';
import type { OpenSkiesE2E } from '../../e2eHook';
import type { Vec3 } from '@/sim/types';
import type { WeatherSystem } from '../weather/WeatherSystem';
import { isWeatherPresetId, type CloudKind, type WeatherPresetId } from '../weather/presets';
import type { WorldViewer } from '../viewer';
import type { SkySystem } from './SkySystem';
import { describeZone, zoneClock, type ZoneKind } from './timeZone';

export interface E2ESky {
  realTime: boolean;
  /** The world clock, ISO 8601 UTC. */
  iso: string;
  timeMs: number;
  /** Sun above the aircraft's horizon, degrees. */
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  /** 0 (night) .. 1 (day) at the camera. */
  daylight: number;
  localDate: string;
  localMinutes: number;
  utcOffsetMinutes: number;
  /** The aircraft's IANA time zone ('Etc/GMT+2' at sea), null for solar time. */
  timeZone: string | null;
  timeZoneKind: ZoneKind;
  /** "Europe/Paris, UTC+1" / "nautical zone, UTC−2" / "solar time at 30.0° W, UTC−2". */
  timeLabel: string;
  shadows: boolean;
  hdr: boolean;
  /** The atmosphere pass's grade multiplier (exposure x tint) and haze extinction (1/m). */
  grade: [number, number, number];
  hazeExtinction: number;
}

export interface E2EWeather {
  preset: WeatherPresetId;
  visibilityM: number;
  groundRefM: number;
  layers: { kind: CloudKind; baseM: number; topM: number; coverage: number; drawn: number }[];
  cameraInCloud: boolean;
  cameraCumulus: number;
  cameraInSlab: boolean;
  sunlight: number;
  windEnabled: boolean;
  /** Wind at the aircraft from the latest physics step. */
  wind: { fromDeg: number; speedMs: number; turbulence: number; windNED: Vec3 };
  /** The wind the flight model is flying in (Environment.windNED). */
  modelWindNED: Vec3;
}

export interface E2EBrightness {
  /** Mean luminance 0..1 of the whole picture, and of its upper and lower halves. */
  mean: number;
  top: number;
  bottom: number;
}

export interface E2EEnvironment {
  readonly sky: E2ESky;
  /** Local date 'YYYY-MM-DD' and minutes after local midnight at the aircraft. */
  setLocalTime(date: string, minutes: number): void;
  setRealTime(on: boolean): void;
  /** An exact instant, ISO 8601. */
  setInstant(iso: string): void;
  /** Where the renderer puts the sun at a place this frame. */
  rendererSun(latDeg: number, lonDeg: number): { azimuthDeg: number; elevationDeg: number };
  readonly weather: E2EWeather;
  setWeather(id: string): void;
  setWindEnabled(on: boolean): void;
  readonly audio: AudioStatus;
  /** Renders a frame and measures the picture (canvas read-back, downsampled). */
  measureBrightness(): E2EBrightness;
}

declare module '../../e2eHook' {
  interface OpenSkiesE2E {
    /** Time of day, weather, wind and sound (world/sky/environmentE2E.ts). */
    environment?: E2EEnvironment;
  }
}

export interface EnvironmentE2ESources {
  viewer: WorldViewer;
  sky: SkySystem;
  weather: WeatherSystem;
  audio: AudioSystem;
  /** The wind the flight model is flying in. */
  modelWindNED: () => Readonly<Vec3>;
}

const PROBE_WIDTH = 96;
const PROBE_HEIGHT = 54;

/** Installs `api.environment`; returns the uninstaller. */
export function installEnvironmentE2E(api: OpenSkiesE2E, sources: EnvironmentE2ESources): () => void {
  const { viewer, sky, weather, audio } = sources;
  let probe: CanvasRenderingContext2D | null = null;

  const environment: E2EEnvironment = {
    get sky(): E2ESky {
      const timeMs = sky.timeMs;
      const zone = sky.localZone;
      const clock = zoneClock(zone, timeMs);
      const params = sky.fx.params;
      return {
        realTime: sky.realTime,
        iso: new Date(timeMs).toISOString(),
        timeMs,
        sunElevationDeg: sky.sunElevationDeg,
        sunAzimuthDeg: sky.sunAzimuthDeg,
        daylight: sky.daylight,
        localDate: clock.date,
        localMinutes: clock.minutes,
        utcOffsetMinutes: clock.offsetMinutes,
        timeZone: zone.id,
        timeZoneKind: zone.kind,
        timeLabel: describeZone(zone, clock.offsetMinutes),
        shadows: viewer.scene.shadowMap.enabled,
        hdr: viewer.scene.highDynamicRange,
        grade: [params.grade[0], params.grade[1], params.grade[2]],
        hazeExtinction: params.hazeExtinction,
      };
    },
    setLocalTime: (date, minutes) => sky.setLocalTime(date, minutes),
    setRealTime: (on) => sky.setRealTime(on),
    setInstant: (iso) => {
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) {
        throw new Error(`Not an ISO 8601 instant: ${iso}`);
      }
      sky.setInstant(ms);
    },
    rendererSun: (latDeg, lonDeg) => sky.rendererSunAt(latDeg, lonDeg),
    get weather(): E2EWeather {
      const view = weather.view;
      const model = sources.modelWindNED();
      return {
        preset: view.preset.id,
        visibilityM: view.visibilityM,
        groundRefM: view.groundRefM,
        layers: view.layers.map((layer) => ({ ...layer })),
        cameraInCloud: view.cameraInSlab || view.cameraCumulus > 0.5,
        cameraCumulus: view.cameraCumulus,
        cameraInSlab: view.cameraInSlab,
        sunlight: view.sunlight,
        windEnabled: view.windEnabled,
        wind: {
          fromDeg: view.wind.fromDeg,
          speedMs: view.wind.speedMs,
          turbulence: view.wind.turbulence,
          windNED: [view.wind.windNED[0], view.wind.windNED[1], view.wind.windNED[2]],
        },
        modelWindNED: [model[0], model[1], model[2]],
      };
    },
    setWeather: (id) => {
      if (!isWeatherPresetId(id)) {
        throw new Error(`Unknown weather preset: ${id}`);
      }
      weather.setPreset(id);
    },
    setWindEnabled: (on) => weather.setWindEnabled(on),
    get audio() {
      return audio.status;
    },
    measureBrightness: () => {
      if (probe === null) {
        const canvas = document.createElement('canvas');
        canvas.width = PROBE_WIDTH;
        canvas.height = PROBE_HEIGHT;
        probe = canvas.getContext('2d', { willReadFrequently: true });
        if (probe === null) {
          throw new Error('2D canvas is unavailable');
        }
      }
      // Read the drawing buffer in the same task as the render, before it is presented.
      viewer.render();
      probe.drawImage(viewer.canvas, 0, 0, PROBE_WIDTH, PROBE_HEIGHT);
      const { data } = probe.getImageData(0, 0, PROBE_WIDTH, PROBE_HEIGHT);
      let top = 0;
      let bottom = 0;
      const half = (PROBE_WIDTH * PROBE_HEIGHT) / 2;
      for (let i = 0; i < data.length; i += 4) {
        const luminance = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
        if (i / 4 < half) {
          top += luminance;
        } else {
          bottom += luminance;
        }
      }
      return { mean: (top + bottom) / (2 * half), top: top / half, bottom: bottom / half };
    },
  };

  api.environment = environment;
  return () => {
    if (api.environment === environment) {
      delete api.environment;
    }
  };
}
