/**
 * Time of day and the look of the air: the world clock (real current instant or a chosen local
 * date and time), the sun over the aircraft, and the atmosphere pass (haze, cloud white-out,
 * night and dusk grading) fed from the weather.
 *
 *   engine.sky.setRealTime(true)              the real current instant ("Real local time")
 *   engine.sky.setLocalTime('2026-06-21', 1110)  local date + minutes after midnight at the aircraft
 *   engine.sky.setInstant(utcMs)              an exact instant (UTC)
 *   engine.sky.realTime / timeMs / sunElevationDeg / daylight
 *
 * The sun itself is Cesium's (SunLight, sky atmosphere, globe day/night shading with dynamic
 * atmosphere lighting, all set up in world/viewer.ts): this system only moves the clock. To make
 * Cesium place the sun with full precision it preloads the IAU 2006 precession-nutation data
 * (Cesium's own asset files) around the current date; until it arrives Cesium uses its simpler
 * Earth-rotation model, which is within 0.4 degrees (tests/unit/environment/solar.test.ts).
 *
 * Local time is the civil time of the time zone the aircraft is in (timeZone.ts: an offline
 * lat/lon -> IANA zone lookup, the browser's Intl for the offset including daylight saving time,
 * nautical time over the open sea), with mean solar time (localTime.ts) only as the fallback for
 * a zone the browser does not know.
 */
import {
  Cartesian3,
  Ellipsoid,
  JulianDate,
  Math as CesiumMath,
  Matrix3,
  Matrix4,
  Simon1994PlanetaryPositions,
  TimeInterval,
  Transforms,
} from 'cesium';
import { environmentStore } from '@/state/environmentStore';
import type { EngineSubsystem } from '../../Engine';
import { IN_CLOUD_VISIBILITY_M, type AircraftFix, type WeatherSystem } from '../weather/WeatherSystem';
import type { WorldViewer } from '../viewer';
import type { QualityManager } from '../qualityApplier';
import { AtmosphereFx } from './atmosphereFx';
import { extinctionForVisibility, hazeProfile, hazeViewpoint } from './hazeOptics';
import { hazeColor, sceneGrade } from './grading';
import { daylightFactor, solarDay, solarPosition } from './solar';
import { sunAzimuthElevation } from './sunDirection';
import { describeZone, zoneAt, zoneClock, zoneInstant, zoneOffsetMinutes, type LocalZone } from './timeZone';

/** In real-time mode the clock may drift this far from the system clock before it is re-synchronised. */
const REAL_TIME_TOLERANCE_MS = 2_000;
/** A clock further than this from the system clock in real-time mode was set by someone else. */
const FOREIGN_SET_MS = 60_000;
/** How often the UI store is refreshed, seconds. */
const PUBLISH_INTERVAL_S = 0.5;
/**
 * Share of the clear-air haze layer added over the sky: none, because Cesium's sky atmosphere
 * already draws the clear air (the boundary-layer haze is all ours).
 */
const SKY_ALOFT_SHARE = 0;
/** Shadows need a sun at least this high and at least this much direct sunlight. */
const SHADOW_MIN_SUN_DEG = 3;
const SHADOW_MIN_SUNLIGHT = 0.6;
/** Half-width of the window of IAU 2006 data preloaded around the current date, days. */
const ICRF_WINDOW_DAYS = 10;
/** The time zone is looked up again when the aircraft has moved this far, degrees (about 1 km). */
const ZONE_CELL_DEG = 0.01;

export interface SkySystemOptions {
  viewer: WorldViewer;
  quality: QualityManager;
  weather: WeatherSystem;
  aircraft: AircraftFix;
  /** Unix ms now (system clock). */
  now?: () => number;
}

export class SkySystem implements EngineSubsystem {
  readonly name = 'sky';
  readonly fx: AtmosphereFx;

  private readonly viewer: WorldViewer;
  private readonly quality: QualityManager;
  private readonly weather: WeatherSystem;
  private readonly aircraft: AircraftFix;
  private readonly now: () => number;
  private isRealTime = true;
  private sunElevation = 45;
  private sunAzimuth = 180;
  private cameraSunElevation = 45;
  private sincePublish = Infinity;
  private icrfFrom = Number.POSITIVE_INFINITY;
  private icrfTo = Number.NEGATIVE_INFINITY;
  private icrfPending = false;
  private disposed = false;
  private readonly scratchUp = new Cartesian3();
  private readonly scratchTime = new JulianDate();
  private readonly removePreRender: () => void;
  /** Ellipsoidal height of the ground the haze is reckoned from (the weather's regional ground). */
  private hazeReferenceM = 0;
  /** The overcast deck (ellipsoidal heights), or null. */
  private slab: { baseM: number; topM: number } | null = null;
  /** What the haze colour depends on besides the camera height. */
  private hazeLight = { elevation: 45, whiteness: 0, sunlight: 1 };
  private zoneCache: { latKey: number; lonKey: number; zone: LocalZone } | null = null;

  constructor(options: SkySystemOptions) {
    this.viewer = options.viewer;
    this.quality = options.quality;
    this.weather = options.weather;
    this.aircraft = options.aircraft;
    this.now = options.now ?? (() => Date.now());
    this.fx = new AtmosphereFx(this.viewer.scene.postProcessStages);
    // The camera-dependent part of the pass is set from the camera exactly as it is rendered:
    // other systems (the e2e camera pin, for one) may still move it after this system's frame.
    this.removePreRender = this.viewer.scene.preRender.addEventListener(() => this.updateCamera());
    this.setRealTime(true);
  }

  /** True while the world shows the real current instant. */
  get realTime(): boolean {
    return this.isRealTime;
  }

  /** The world clock, Unix ms (UTC). */
  get timeMs(): number {
    return JulianDate.toDate(this.viewer.clock.currentTime).getTime();
  }

  /** Sun above the aircraft's horizon, degrees (refraction included). */
  get sunElevationDeg(): number {
    return this.sunElevation;
  }

  get sunAzimuthDeg(): number {
    return this.sunAzimuth;
  }

  /** 0 (night) .. 1 (day) at the camera: for anything else that wants to dim at night (cockpit lights...). */
  get daylight(): number {
    return daylightFactor(this.cameraSunElevation);
  }

  /** The aircraft's longitude, degrees east (solar time, the fallback, is reckoned from it). */
  get localLonDeg(): number {
    return this.aircraftLonDeg();
  }

  /** The time zone the aircraft is in now (civil, nautical, or solar as the fallback). */
  get localZone(): LocalZone {
    const latDeg = this.aircraftLatDeg();
    const lonDeg = this.aircraftLonDeg();
    const latKey = Math.round(latDeg / ZONE_CELL_DEG);
    const lonKey = Math.round(lonDeg / ZONE_CELL_DEG);
    const cached = this.zoneCache;
    if (cached !== null && cached.latKey === latKey && cached.lonKey === lonKey) {
      return cached.zone;
    }
    const zone = zoneAt(latDeg, lonDeg, { utcMs: this.timeMs });
    this.zoneCache = { latKey, lonKey, zone };
    return zone;
  }

  /** true: follow the real current instant; false: keep the present world time and let it run on. */
  setRealTime(realTime: boolean): void {
    this.isRealTime = realTime;
    if (realTime) {
      this.setClock(this.now());
    }
    this.publish();
  }

  /**
   * Sets the world clock to a local (civil: the aircraft's time zone, daylight saving included)
   * date and time of day at the aircraft and leaves real-time mode. The clock then runs on at
   * normal speed.
   * @param date 'YYYY-MM-DD'.
   * @param minutes after local midnight, 0..1440.
   */
  setLocalTime(date: string, minutes: number): void {
    this.setInstant(zoneInstant(this.localZone, date, minutes));
  }

  /** Sets the world clock to an instant (Unix ms, UTC) and leaves real-time mode. */
  setInstant(utcMs: number): void {
    this.isRealTime = false;
    this.setClock(utcMs);
    this.publish();
  }

  /**
   * The direction Cesium lights the scene from this frame (Earth-fixed), computed exactly as the
   * renderer does it (UniformState: Simon 1994 sun position, ICRF -> fixed rotation with the
   * TEME fallback). For tests.
   */
  rendererSunDirection(): Cartesian3 {
    const time = this.viewer.clock.currentTime;
    const matrix =
      Transforms.computeIcrfToCentralBodyFixedMatrix(time, new Matrix3()) ??
      Transforms.computeTemeToPseudoFixedMatrix(time, new Matrix3());
    const position = Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time, new Cartesian3());
    return Cartesian3.normalize(Matrix3.multiplyByVector(matrix, position, position), position);
  }

  /** Sun azimuth / elevation at a place as the renderer places it, degrees. */
  rendererSunAt(latDeg: number, lonDeg: number): { azimuthDeg: number; elevationDeg: number } {
    return sunAzimuthElevation(this.rendererSunDirection(), latDeg, lonDeg);
  }

  frame(dtReal: number): void {
    if (this.disposed) {
      return;
    }
    const nowMs = this.timeMs;
    if (this.isRealTime) {
      const system = this.now();
      const drift = Math.abs(nowMs - system);
      if (drift > FOREIGN_SET_MS) {
        // Someone else set the clock (world.setTime, the test hook): that is a chosen time.
        this.isRealTime = false;
        this.publish();
      } else if (drift > REAL_TIME_TOLERANCE_MS) {
        this.setClock(system);
      }
    }
    this.ensureIcrfData(nowMs);

    const latDeg = this.aircraftLatDeg();
    const lonDeg = this.aircraftLonDeg();
    const sun = solarPosition(nowMs, latDeg, lonDeg);
    this.sunElevation = sun.elevationDeg;
    this.sunAzimuth = sun.azimuthDeg;
    const camera = this.viewer.camera;
    const cameraCarto = camera.positionCartographic;
    const cameraLat = cameraCarto.latitude * CesiumMath.DEGREES_PER_RADIAN;
    const cameraLon = cameraCarto.longitude * CesiumMath.DEGREES_PER_RADIAN;
    this.cameraSunElevation = solarPosition(nowMs, cameraLat, cameraLon).elevationDeg;
    this.weather.setSunElevation(this.cameraSunElevation);

    this.updateFx();
    this.updateShadows();

    this.sincePublish += dtReal;
    if (this.sincePublish >= PUBLISH_INTERVAL_S) {
      this.publish();
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.removePreRender();
    if (!this.viewer.isDestroyed()) {
      this.fx.dispose();
    }
  }

  /** The weather- and sun-driven part of the pass (once per frame). */
  private updateFx(): void {
    const view = this.weather.view;
    const preset = view.preset;
    const params = this.fx.params;

    const elevation = this.cameraSunElevation;
    const sunlight = view.sunlight;
    this.hazeLight = { elevation, whiteness: preset.hazeWhiteness, sunlight };
    const profile = hazeProfile(preset);
    params.hazeExtinction = profile.hazeExtinction;
    params.hazeScaleHeightM = profile.hazeScaleHeightM;
    params.aloftExtinction = profile.aloftExtinction;
    params.aloftScaleHeightM = profile.aloftScaleHeightM;
    params.skyAloftShare = SKY_ALOFT_SHARE;
    this.hazeReferenceM = view.groundRefM;
    this.slab = view.slab;

    params.localCloudExtinction = view.cameraCumulus * extinctionForVisibility(IN_CLOUD_VISIBILITY_M);
    params.cloudColor = this.weather.insideColour();

    const grade = sceneGrade(elevation, sunlight);
    params.grade = grade.grade;
    params.desaturate = grade.desaturate;
    this.updateCamera();
  }

  /** The camera-dependent part of the pass: local up in eye coordinates, camera height, the slab around it. */
  private updateCamera(): void {
    if (this.disposed) {
      return;
    }
    const params = this.fx.params;
    const camera = this.viewer.camera;
    const up = Ellipsoid.WGS84.geodeticSurfaceNormal(camera.positionWC, this.scratchUp);
    Matrix4.multiplyByPointAsVector(camera.viewMatrix, up, up);
    Cartesian3.normalize(up, up);
    params.upEC.x = up.x;
    params.upEC.y = up.y;
    params.upEC.z = up.z;

    const cameraHeightM = camera.positionCartographic.height;
    const viewpoint = hazeViewpoint(cameraHeightM, this.hazeReferenceM);
    params.cameraRadiusM = viewpoint.radiusM;
    params.cameraAltitudeM = viewpoint.altitudeM;
    const light = this.hazeLight;
    params.hazeColor = hazeColor(light.elevation, light.whiteness, light.sunlight, viewpoint.altitudeM);

    const slab = this.slab;
    if (slab !== null && cameraHeightM > slab.baseM && cameraHeightM < slab.topM) {
      params.slabExtinction = extinctionForVisibility(IN_CLOUD_VISIBILITY_M);
      params.slabBottomAboveCameraM = slab.baseM - cameraHeightM;
      params.slabTopAboveCameraM = slab.topM - cameraHeightM;
    } else {
      params.slabExtinction = 0;
      params.slabBottomAboveCameraM = 0;
      params.slabTopAboveCameraM = 0;
    }
  }

  /** Shadows only where there is a sun to cast them: off at night and under the overcast. */
  private updateShadows(): void {
    const shadowMap = this.viewer.scene.shadowMap;
    const wanted =
      this.quality.settings.shadows &&
      this.cameraSunElevation > SHADOW_MIN_SUN_DEG &&
      this.weather.view.sunlight >= SHADOW_MIN_SUNLIGHT;
    if (shadowMap.enabled !== wanted) {
      shadowMap.enabled = wanted;
    }
  }

  private setClock(utcMs: number): void {
    JulianDate.fromDate(new Date(utcMs), this.scratchTime);
    JulianDate.clone(this.scratchTime, this.viewer.clock.currentTime);
    this.viewer.clock.multiplier = 1;
    this.viewer.clock.shouldAnimate = true;
  }

  /** Asks Cesium to load the precise Earth-orientation data around the current date. */
  private ensureIcrfData(nowMs: number): void {
    if (this.icrfPending || (nowMs >= this.icrfFrom && nowMs <= this.icrfTo)) {
      return;
    }
    this.icrfPending = true;
    const dayMs = 86_400_000;
    const from = nowMs - ICRF_WINDOW_DAYS * dayMs;
    const to = nowMs + ICRF_WINDOW_DAYS * dayMs;
    const interval = new TimeInterval({
      start: JulianDate.fromDate(new Date(from)),
      stop: JulianDate.fromDate(new Date(to)),
    });
    Transforms.preloadIcrfFixed(interval)
      .then(() => {
        this.icrfFrom = from + dayMs;
        this.icrfTo = to - dayMs;
      })
      .catch(() => {
        // The data could not be fetched: Cesium keeps using its Earth-rotation model (within
        // 0.4 degrees). Do not ask again for this window.
        this.icrfFrom = from;
        this.icrfTo = to;
      })
      .finally(() => {
        this.icrfPending = false;
      });
  }

  private aircraftLatDeg(): number {
    return this.aircraft.latRad * CesiumMath.DEGREES_PER_RADIAN;
  }

  private aircraftLonDeg(): number {
    return this.aircraft.lonRad * CesiumMath.DEGREES_PER_RADIAN;
  }

  /** Pushes the low-frequency state to the UI store. */
  private publish(): void {
    this.sincePublish = 0;
    const timeMs = this.timeMs;
    const latDeg = this.aircraftLatDeg();
    const lonDeg = this.aircraftLonDeg();
    const zone = this.localZone;
    const clock = zoneClock(zone, timeMs);
    // The solar day that contains the local noon of today.
    const day = solarDay(zoneInstant(zone, clock.date, 12 * 60), latDeg, lonDeg);
    // Minutes after today's local midnight on the local clock (right across a daylight-saving change).
    const midnightWall = Date.parse(`${clock.date}T00:00:00Z`);
    const toLocalMinutes = (ms: number | null) =>
      ms === null ? null : (ms + zoneOffsetMinutes(zone, ms) * 60_000 - midnightWall) / 60_000;
    const view = this.weather.view;
    environmentStore.setState({
      realTime: this.isRealTime,
      timeMs,
      localDate: clock.date,
      localMinutes: clock.minutes,
      utcOffsetMinutes: clock.offsetMinutes,
      timeZone: zone.id,
      timeZoneKind: zone.kind,
      timeBasisLabel: describeZone(zone, clock.offsetMinutes),
      sunElevationDeg: this.sunElevation,
      sunriseMinutes: toLocalMinutes(day.sunriseMs),
      sunsetMinutes: toLocalMinutes(day.sunsetMs),
      weather: view.preset.id,
      windFromDeg: view.wind.fromDeg,
      windSpeedMs: view.wind.speedMs,
      visibilityM: view.visibilityM,
      inCloud: view.cameraInSlab || view.cameraCumulus > 0.5,
    });
  }
}
