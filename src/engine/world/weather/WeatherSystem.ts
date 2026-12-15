/**
 * Weather: the active preset's cloud layers around the player, the wind the aircraft flies in,
 * and what the camera sees of it (visibility, inside cloud or not) for the atmosphere pass.
 *
 *   engine.weather.setPreset(id)   'clear' | 'scattered' | 'overcast' | 'haze' (presets.ts)
 *   engine.weather.preset          the active preset
 *   engine.weather.view            per-frame state the sky system and the UI read (WeatherView)
 *   engine.weather.airMass         the function FlightSystem calls every physics step to fill
 *                                  Environment.windNED / turbulence (wired by the Engine)
 *
 * Heights of cloud and haze are measured from a "regional ground": the terrain averaged over
 * a few kilometres around the aircraft, smoothed over seconds, so a cumulus base stays put
 * when the aircraft crosses a hill but rises over a plateau.
 *
 * Quality: how far out cumulus are drawn and how many follows the graphics quality
 * (cumulusBudget); the overcast deck is two textured rectangles at any quality.
 */
import { Math as CesiumMath, type Camera } from 'cesium';
import type { Environment } from '@/sim/types';
import { geoidUndulation } from '@/lib/geo/geoid';
import type { EngineSubsystem } from '../../Engine';
import type { QualitySettings } from '../quality';
import { cloudColor, type Rgb } from '../sky/grading';
import { daylightFactor } from '../sky/solar';
import type { World } from '../World';
import { CumulusLayer, type CumulusBudget } from './CumulusLayer';
import { WEATHER_PRESETS, visibilityAt, type CloudKind, type WeatherPreset, type WeatherPresetId } from './presets';
import { StratusDeck } from './StratusDeck';
import { createWindSample, windAt, type WindSample } from './wind';

/** Visibility inside cloud, metres. */
export const IN_CLOUD_VISIBILITY_M = 70;
/** Regional ground: samples this far out from the aircraft (plus the point under it), metres. */
const GROUND_RING_M = 6_000;
/** Seconds between regional ground samples, and the smoothing time constant. */
const GROUND_SAMPLE_S = 2;
const GROUND_SMOOTHING_S = 8;
const METRES_PER_DEG = 111_195;

/** Where the aircraft is, as the flight system reports it. */
export interface AircraftFix {
  latRad: number;
  lonRad: number;
  heightM: number;
}

export interface WeatherLayerState {
  kind: CloudKind;
  /** Ellipsoidal heights of base and tops, metres. */
  baseM: number;
  topM: number;
  coverage: number;
  /** Cumulus drawn right now (1 for the deck). */
  drawn: number;
}

/** What the camera and the aircraft are in this frame. */
export interface WeatherView {
  preset: WeatherPreset;
  /** Ellipsoidal height of the regional ground, metres. */
  groundRefM: number;
  layers: WeatherLayerState[];
  /** The overcast deck's heights (ellipsoidal), or null without one. */
  slab: { baseM: number; topM: number } | null;
  /** 0..1 how deep the camera is in a cumulus. */
  cameraCumulus: number;
  cameraInSlab: boolean;
  /** Visibility at the camera, metres. */
  visibilityM: number;
  /** Share of direct sunlight reaching the camera (1 above the overcast deck). */
  sunlight: number;
  /** Wind at the aircraft from the latest physics step. */
  wind: WindSample;
  /** False when wind has been switched off (tests). */
  windEnabled: boolean;
}

/** How far out and how many cumulus to draw at a quality. */
export function cumulusBudget(settings: QualitySettings): CumulusBudget {
  const radiusM = Math.min(Math.max(settings.objectRadiusM * 4.5, 7_000), 27_000);
  const reduced = !settings.hdr && !settings.shadows;
  const maxClouds = Math.round(Math.min(Math.max(0.24 * (radiusM / 1_000) ** 2, 12), 170) * (reduced ? 0.7 : 1));
  return { radiusM, maxClouds };
}

export interface WeatherSystemOptions {
  world: World;
  camera: Camera;
  /** The aircraft's position, mutated in place by the flight system. */
  aircraft: AircraftFix;
  /** Initial preset; default 'clear'. */
  preset?: WeatherPresetId;
  /** Initial wind switch; default true. */
  windEnabled?: boolean;
}

export class WeatherSystem implements EngineSubsystem {
  readonly name = 'weather';
  readonly view: WeatherView;

  private readonly world: World;
  private readonly camera: Camera;
  private readonly aircraft: AircraftFix;
  private cumulus: CumulusLayer | null = null;
  private deck: StratusDeck | null = null;
  private groundRef: number | null = null;
  private groundTarget: number | null = null;
  private sinceGroundSample = Infinity;
  private aircraftCloud: CloudKind | null = null;
  private sunElevationDeg = 45;
  private disposed = false;
  private readonly removeQualityListener: () => void;

  constructor(options: WeatherSystemOptions) {
    this.world = options.world;
    this.camera = options.camera;
    this.aircraft = options.aircraft;
    const preset = WEATHER_PRESETS[options.preset ?? 'clear'];
    this.view = {
      preset,
      groundRefM: 0,
      layers: [],
      slab: null,
      cameraCumulus: 0,
      cameraInSlab: false,
      visibilityM: preset.visibilityM,
      sunlight: preset.sunlight,
      wind: createWindSample(),
      windEnabled: options.windEnabled ?? true,
    };
    this.removeQualityListener = this.world.quality.onChange((settings) => this.cumulus?.setBudget(cumulusBudget(settings)));
    this.buildLayers();
  }

  get preset(): WeatherPreset {
    return this.view.preset;
  }

  /** Switches the weather at once (clouds rebuilt, wind and visibility follow). */
  setPreset(id: WeatherPresetId): void {
    if (this.disposed || id === this.view.preset.id) {
      return;
    }
    this.view.preset = WEATHER_PRESETS[id];
    this.buildLayers();
  }

  /** Wind on (default) or off; off is for tests that need still air. Clouds stay as they are. */
  setWindEnabled(enabled: boolean): void {
    this.view.windEnabled = enabled;
  }

  /** The sky system tells the weather where the sun is (cloud brightness and colours). */
  setSunElevation(elevationDeg: number): void {
    this.sunElevationDeg = elevationDeg;
  }

  /**
   * Fills the air mass at the aircraft into the flight model's environment. Called by the
   * flight system every physics step (120 Hz), so it allocates nothing.
   * @param aglM height above the surface under the aircraft, or null when unknown.
   * @param timeS simulated seconds (gust phase).
   */
  readonly airMass = (latRad: number, lonRad: number, heightM: number, aglM: number | null, timeS: number, env: Environment): void => {
    const sample = this.view.wind;
    if (!this.view.windEnabled) {
      sample.windNED[0] = 0;
      sample.windNED[1] = 0;
      sample.windNED[2] = 0;
      sample.speedMs = 0;
      sample.turbulence = 0;
    } else {
      const agl = aglM ?? heightM - (this.groundRef ?? geoidUndulation(latRad * CesiumMath.DEGREES_PER_RADIAN, lonRad * CesiumMath.DEGREES_PER_RADIAN));
      windAt(this.view.preset.wind, agl, latRad * CesiumMath.DEGREES_PER_RADIAN, timeS, this.aircraftCloud, sample);
    }
    env.windNED[0] = sample.windNED[0];
    env.windNED[1] = sample.windNED[1];
    env.windNED[2] = sample.windNED[2];
    env.turbulence = sample.turbulence;
  };

  frame(dtReal: number): void {
    if (this.disposed) {
      return;
    }
    const latDeg = this.aircraft.latRad * CesiumMath.DEGREES_PER_RADIAN;
    const lonDeg = this.aircraft.lonRad * CesiumMath.DEGREES_PER_RADIAN;
    this.updateGround(latDeg, lonDeg, dtReal);
    const ground = this.groundRef ?? geoidUndulation(latDeg, lonDeg);
    this.view.groundRefM = ground;

    const camera = this.camera.positionCartographic;
    const cameraLat = camera.latitude * CesiumMath.DEGREES_PER_RADIAN;
    const cameraLon = camera.longitude * CesiumMath.DEGREES_PER_RADIAN;
    const preset = this.view.preset;
    const day = daylightFactor(this.sunElevationDeg);

    this.view.cameraCumulus = 0;
    this.view.cameraInSlab = false;
    this.view.slab = null;
    this.aircraftCloud = null;
    for (const [index, layer] of preset.layers.entries()) {
      const baseM = ground + layer.baseAglM;
      const topM = ground + layer.topAglM;
      const state = this.view.layers[index];
      state.baseM = baseM;
      state.topM = topM;
      if (layer.kind === 'cumulus' && this.cumulus !== null) {
        this.cumulus.update(latDeg, lonDeg, baseM, Math.max(0.08, day * (0.75 + 0.25 * preset.sunlight)));
        state.drawn = this.cumulus.count;
        this.view.cameraCumulus = this.cumulus.insideAt(cameraLat, cameraLon, camera.height);
        if (this.cumulus.insideAt(latDeg, lonDeg, this.aircraft.heightM) > 0.3) {
          this.aircraftCloud = 'cumulus';
        }
      } else if (layer.kind === 'stratus' && this.deck !== null) {
        this.deck.update(
          latDeg,
          lonDeg,
          baseM,
          topM,
          cloudColor(this.sunElevationDeg, 'bottom', preset.sunlight),
          cloudColor(this.sunElevationDeg, 'top', 1),
        );
        state.drawn = 1;
        this.view.slab = { baseM, topM };
        this.view.cameraInSlab = camera.height > baseM && camera.height < topM;
        if (this.aircraft.heightM > baseM && this.aircraft.heightM < topM) {
          this.aircraftCloud = 'stratus';
        }
      }
    }

    const slab = this.view.slab;
    this.view.sunlight = slab !== null && camera.height >= slab.topM ? 1 : preset.sunlight;
    this.view.visibilityM =
      this.view.cameraInSlab || this.view.cameraCumulus > 0.5
        ? IN_CLOUD_VISIBILITY_M
        : visibilityAt(preset, camera.height - ground);
  }

  /** Colour of the inside of the cloud the camera is in (for the atmosphere pass). */
  insideColour(): Rgb {
    return cloudColor(this.sunElevationDeg, 'inside', this.view.preset.sunlight);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.removeQualityListener();
    this.cumulus?.dispose();
    this.deck?.dispose();
    this.cumulus = null;
    this.deck = null;
  }

  private buildLayers(): void {
    this.cumulus?.dispose();
    this.deck?.dispose();
    this.cumulus = null;
    this.deck = null;
    const primitives = this.world.viewer.scene.primitives;
    this.view.layers = this.view.preset.layers.map((layer) => {
      if (layer.kind === 'cumulus') {
        this.cumulus = new CumulusLayer(primitives, layer, cumulusBudget(this.world.quality.settings));
      } else {
        this.deck = new StratusDeck(primitives);
      }
      return { kind: layer.kind, baseM: 0, topM: 0, coverage: layer.coverage, drawn: 0 };
    });
  }

  /** Samples the terrain around the aircraft every few seconds and eases the reference towards it. */
  private updateGround(latDeg: number, lonDeg: number, dt: number): void {
    this.sinceGroundSample += dt;
    if (this.sinceGroundSample >= GROUND_SAMPLE_S) {
      this.sinceGroundSample = 0;
      const terrain = this.world.terrain;
      const cos = Math.max(Math.cos(latDeg * CesiumMath.RADIANS_PER_DEGREE), 0.05);
      const heights: number[] = [];
      for (let i = -1; i < 8; i += 1) {
        const bearing = (i * Math.PI) / 4;
        const distance = i < 0 ? 0 : GROUND_RING_M;
        const lat = latDeg + (Math.cos(bearing) * distance) / METRES_PER_DEG;
        const lon = lonDeg + (Math.sin(bearing) * distance) / (METRES_PER_DEG * cos);
        const height = terrain.heightAt(lat * CesiumMath.RADIANS_PER_DEGREE, lon * CesiumMath.RADIANS_PER_DEGREE);
        if (height !== undefined) {
          heights.push(height);
        }
      }
      if (heights.length > 0) {
        heights.sort((a, b) => a - b);
        this.groundTarget = heights[Math.floor(heights.length / 2)];
      }
    }
    if (this.groundTarget === null) {
      return;
    }
    if (this.groundRef === null || Math.abs(this.groundTarget - this.groundRef) > 1_500) {
      // First fix, or a teleport: jump.
      this.groundRef = this.groundTarget;
    } else {
      this.groundRef += (this.groundTarget - this.groundRef) * (1 - Math.exp(-dt / GROUND_SMOOTHING_S));
    }
  }
}
