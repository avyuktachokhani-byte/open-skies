/**
 * FlightSystem: the player's aircraft in the world.
 *
 * It owns the flight model of the selected type and its Environment, steps it in the engine's
 * fixed 120 Hz step, keeps the previous and current pose for render interpolation, feeds the
 * model the ground under the aircraft, detects collisions with the world, and runs the
 * spawn / crash / respawn life cycle.
 *
 * Ground
 * ------
 * `Environment.ground` is a `GroundPlane` from `GroundProbe.groundPlane`, refreshed every step
 * below 150 m above the surface (or while the height is unknown) and at 20 Hz above that. The
 * aircraft's own height is passed as the upper limit, so a bridge deck or arch ABOVE the
 * aircraft is not mistaken for the ground under it. The flight model does gear contact and
 * its own hull-versus-plane test against that plane.
 *
 * Collision (60 Hz, i.e. every second step)
 * -----------------------------------------
 *  1. Terrain: every hull point is compared with the terrain height at its own position
 *     (the plane is only exact under the centre of gravity; a wingtip can meet a slope first).
 *  2. Solids (buildings, landmark shapes, fixture boxes): rays against the pluggable collision
 *     sources, never the terrain:
 *       - one ray per hull point along its own velocity, from where the point was at the last
 *         check to where it is now, so nothing is tunnelled through however fast the aircraft;
 *       - rays along the airframe "bones" (wing, fuselage, fin, tailplane), so a pole or a
 *         wall edge that passes between two hull points is still hit.
 *     Rays only hit what they cross: flying under a deck or through an arch is legal.
 *  3. A look-ahead ray along the velocity vector (10 Hz, against everything including terrain)
 *     feeds the ground-proximity warnings in the telemetry.
 * A hit calls `flightModel.crash(reason)`; the wreck stays put, the crash overlay shows for
 * `CRASH_OVERLAY_S` of simulated time, then the aircraft respawns at the same latitude and
 * longitude, 600 m above the ground, on the same heading, at a cruise-safe speed, trimmed.
 *
 * Spawning
 * --------
 * `spawn()` holds the simulation, asks the GroundProbe to load collision data around the
 * point, and releases the aircraft when it has arrived (or after `SPAWN_TIMEOUT_MS`). An
 * airborne spawn is placed `aglM` above the HIGHEST surface in the run-in area (spawnArea.ts);
 * a ground spawn stands on the surface with the parking brake set. If the ground at the
 * point never became known the aircraft is released in the air at an estimated height and
 * `SpawnResult.estimated` / the store say so.
 */
import { eulerFromBodyToEcefQuat, quatRotate, type EulerAngles } from '@/lib/geo/attitude';
import { ecefToGeodetic, type Geodetic } from '@/lib/geo/ecef';
import { ecefVectorToNed } from '@/lib/geo/frames';
import { geodesicDirect } from '@/lib/geo/geodesic';
import { geoidUndulation } from '@/lib/geo/geoid';
import { DEG_TO_RAD, RAD_TO_DEG, wrap360, wrapLonDeg } from '@/lib/geo/wgs84';
import {
  cleanStallCasMs,
  createFlightModel,
  cruiseSafeSpeedMs,
  type AircraftId,
  type AircraftSpec,
  type ControlInput,
  type CrashReason,
  type Environment,
  type FlightModel,
  type HandlingMode,
  type Quat,
  type Telemetry,
  type Vec3,
} from '@/sim';
import { flightStore } from '@/state/flightStore';
import type { EngineSubsystem } from '../Engine';
import { createControlInput, type ControlState } from '../input/controls';
import type { GroundProbe } from '../world/ground';
import type { WorldFocus } from '../world/layers';
import { LOOK_AHEAD_S, assessHazard, type Hazard } from './hazards';
import {
  GROUND_SPAWN_AREA,
  airSpawnArea,
  spawnAreaReachM,
  surveySpawnArea,
  type SpawnArea,
  type SpawnSurvey,
} from './spawnArea';

export interface SpawnRequest {
  latDeg: number;
  lonDeg: number;
  /** True heading, degrees. */
  headingDeg: number;
  /** 'air': flying, trimmed, `aglM` above the highest ground nearby. 'ground': parked on the surface. */
  mode: 'air' | 'ground';
  /** Height above the highest ground in the run-in area, metres ('air' only). Default 600. */
  aglM?: number;
}

export interface SpawnResult {
  /** False when the spawn was superseded by a later one (or the system was disposed) before it finished. */
  released: boolean;
  /** How the aircraft was actually placed (a ground spawn falls back to 'air' on unknown ground). */
  mode: 'air' | 'ground';
  /** True when the ground at the point was unknown and the height is an estimate. */
  estimated: boolean;
  /** Surface height the placement was measured from, ellipsoidal metres; null when unknown. */
  groundHeightM: number | null;
  /** Ellipsoidal height of the aircraft's centre of gravity after the spawn, metres. */
  altM: number;
}

/** `Telemetry` of the flight model plus what the engine knows around it. */
export interface FlightTelemetry extends Telemetry {
  aircraftId: AircraftId;
  /** Ground-proximity warning in effect, or null. */
  hazard: Hazard | null;
  parkingBrake: boolean;
  /** Gear lever position (the gear itself is `gearPos`). */
  gearLeverDown: boolean;
  /** Speedbrake lever, 0..1. */
  spoilerLever: number;
  /** Simulated seconds since the last spawn. */
  flightTimeS: number;
}

/**
 * Fills `env.windNED` (air-mass velocity, m/s NED) and `env.turbulence` (0..1) for the aircraft at a
 * geodetic position (radians, ellipsoidal metres; `aglM` null when the ground is unknown) and
 * simulated time `timeS`. Installed with `setAirMass` (the weather system); none = still air.
 */
export type AirMassSource = (
  latRad: number,
  lonRad: number,
  heightM: number,
  aglM: number | null,
  timeS: number,
  env: Environment,
) => void;

export const DEFAULT_SPAWN_AGL_M = 600;
/** Simulated seconds the crash overlay stays up before the respawn. */
export const CRASH_OVERLAY_S = 2.5;
/** Real milliseconds a spawn waits for ground data before releasing the aircraft anyway. */
export const SPAWN_TIMEOUT_MS = 20_000;
const MIN_SPAWN_AGL_M = 30;
const MAX_SPAWN_AGL_M = 15_000;

/** Below this height above the surface the ground plane is refreshed every step. */
const NEAR_GROUND_AGL_M = 150;
/** Steps between ground refreshes when higher (120 Hz / 6 = 20 Hz). */
const FAR_GROUND_INTERVAL = 6;
/** Steps between collision checks (120 Hz / 2 = 60 Hz). */
const COLLISION_INTERVAL = 2;
/** Steps between look-ahead rays (120 Hz / 12 = 10 Hz). */
const LOOK_AHEAD_INTERVAL = 12;
/** Surfaces up to this far above the centre of gravity still count as "under" the aircraft. */
const GROUND_HEADROOM_M = 0.5;
/** A hull point this far under the terrain is a crash: in flight / with the wheels on the ground. */
const TERRAIN_TOLERANCE_AIR_M = 0.25;
const TERRAIN_TOLERANCE_GROUND_M = 1;
/** An airborne aircraft swap keeps at least this much height above the surface. */
const SWAP_MIN_AGL_M = 150;
const MAX_LOOK_AHEAD_M = 6_000;

interface PendingSpawn {
  request: Required<SpawnRequest>;
  area: SpawnArea;
  startedMs: number;
  /** The GroundProbe finished loading (successfully or not). */
  loaded: boolean;
  resolve: (result: SpawnResult) => void;
  lastSurveyMs: number;
}

interface Bone {
  /** Indices into the hull-point list; `to` -1 means the fixed body point `centre`. */
  from: number;
  to: number;
  centre: Vec3;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** A spawn request with every field present and within range. */
function normaliseSpawn(request: SpawnRequest): Required<SpawnRequest> {
  const agl = request.aglM;
  return {
    latDeg: clamp(Number.isFinite(request.latDeg) ? request.latDeg : 0, -89.9, 89.9),
    lonDeg: wrapLonDeg(Number.isFinite(request.lonDeg) ? request.lonDeg : 0),
    headingDeg: wrap360(Number.isFinite(request.headingDeg) ? request.headingDeg : 0),
    mode: request.mode === 'ground' ? 'ground' : 'air',
    aglM: clamp(agl !== undefined && Number.isFinite(agl) ? agl : DEFAULT_SPAWN_AGL_M, MIN_SPAWN_AGL_M, MAX_SPAWN_AGL_M),
  };
}

/** Pairs of hull points whose connecting lines trace the airframe (see the file header). */
function buildBones(spec: AircraftSpec): Bone[] {
  const hull = spec.geometry.hull;
  const index = (id: string) => hull.findIndex((point) => point.id === id);
  const bones: Bone[] = [];
  const line = (a: string, b: string) => {
    const from = index(a);
    const to = index(b);
    if (from >= 0 && to >= 0) {
      bones.push({ from, to, centre: [0, 0, 0] });
    }
  };
  line('nose', 'tail');
  line('belly', 'finTip');
  for (let i = 0; i < hull.length; i += 1) {
    const { id, pos } = hull[i];
    if (id.startsWith('wingtip')) {
      // Wings are swept: follow each wing from its tip to the root instead of tip to tip.
      bones.push({ from: i, to: -1, centre: [0, 0, pos[2]] });
    } else if (id.endsWith('L')) {
      line(id, `${id.slice(0, -1)}R`);
    }
  }
  return bones;
}

/** Half the size of the gear footprint: the scale the ground plane is fitted over. */
function groundPlaneRadius(spec: AircraftSpec): number {
  let reach = 0;
  for (const leg of spec.geometry.gear) {
    reach = Math.max(reach, Math.hypot(leg.pos[0], leg.pos[1]));
  }
  return clamp(reach, 3, 30);
}

function createTelemetry(model: FlightModel, env: Environment, aircraftId: AircraftId): FlightTelemetry {
  return {
    ...model.telemetry(env),
    aircraftId,
    hazard: null,
    parkingBrake: false,
    gearLeverDown: true,
    spoilerLever: 0,
    flightTimeS: 0,
  };
}

export class FlightSystem implements EngineSubsystem {
  readonly name = 'flight';

  /** Live telemetry, refreshed once per rendered frame (and after `Engine.advance`). Read, never write. */
  readonly telemetry: FlightTelemetry;
  /** Where the aircraft is, for `World.setFocus`. Mutated in place every frame. */
  readonly worldFocus: WorldFocus & { velocityNED: Vec3 } = { latRad: 0, lonRad: 0, heightM: 0, velocityNED: [0, 0, 0] };

  private model: FlightModel;
  private handling: HandlingMode;
  private readonly env: Environment = { windNED: [0, 0, 0], turbulence: 0, ground: null, isaDeltaK: 0 };
  private airMass: AirMassSource | null = null;
  private readonly input: ControlInput = createControlInput();

  private readonly previousPos: Vec3 = [0, 0, 0];
  private readonly previousQuat: Quat = [0, 0, 0, 1];

  private holding = true;
  private pending: PendingSpawn | null = null;
  private disposed = false;
  private stepIndex = 0;
  private stepsSinceGround = 0;
  private lastSurfaceHeightM: number | null = null;
  private planeRadiusM: number;

  private hullWorld: Float64Array;
  private hullPrevious: Float64Array;
  private hullTracked = false;
  private bones: Bone[];

  private crashTimerS = 0;
  private crashHeadingDeg = 0;
  private aheadDistanceM: number | null = null;
  private aheadSource: string | null = null;
  private aheadRiseM: number | null = null;

  private readonly spawnListeners = new Set<() => void>();

  private readonly geodetic: Geodetic = { lat: 0, lon: 0, height: 0 };
  private readonly pointGeodetic: Geodetic = { lat: 0, lon: 0, height: 0 };
  private readonly euler: EulerAngles = { heading: 0, pitch: 0, roll: 0 };
  private readonly scratchA: Vec3 = [0, 0, 0];
  private readonly scratchB: Vec3 = [0, 0, 0];
  private readonly scratchDir: Vec3 = [0, 0, 0];

  /**
   * @param ground the world's ground and collision façade.
   * @param controls the pilot's controls; the system reads them every step and moves the levers on a spawn.
   * @param now real milliseconds, monotonic (spawn timeout only).
   */
  constructor(
    private readonly ground: GroundProbe,
    private readonly controls: ControlState,
    aircraftId: AircraftId,
    handlingMode: HandlingMode,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.model = createFlightModel(aircraftId);
    this.handling = handlingMode;
    this.planeRadiusM = groundPlaneRadius(this.model.spec);
    this.bones = buildBones(this.model.spec);
    this.hullWorld = new Float64Array(this.model.spec.geometry.hull.length * 3);
    this.hullPrevious = new Float64Array(this.hullWorld.length);
    this.configureControls();
    this.telemetry = createTelemetry(this.model, this.env, aircraftId);
    this.capturePose();
    flightStore.setState({ aircraftId, handlingMode });
  }

  // ---------------------------------------------------------------------------------------
  // Read access
  // ---------------------------------------------------------------------------------------

  get spec(): AircraftSpec {
    return this.model.spec;
  }

  get aircraftId(): AircraftId {
    return this.model.spec.id;
  }

  /** The live simulation state (read only; see FlightModel.state). */
  get state(): FlightModel['state'] {
    return this.model.state;
  }

  get handlingMode(): HandlingMode {
    return this.handling;
  }

  /** True while a spawn is waiting for ground data: the simulation is held and the aircraft is not shown. */
  get spawning(): boolean {
    return this.holding;
  }

  /** True between a crash and the respawn that follows it. */
  get crashed(): boolean {
    return this.model.state.crashed !== null;
  }

  /**
   * The pose to draw: position and attitude interpolated between the last two physics states.
   * @param alpha 0 = previous state, 1 = latest.
   */
  renderPose(alpha: number, outPos: Vec3, outQuat: Quat): void {
    const { pos, quat } = this.model.state;
    const a = this.holding || this.crashed ? 1 : clamp(alpha, 0, 1);
    const b = 1 - a;
    outPos[0] = this.previousPos[0] * b + pos[0] * a;
    outPos[1] = this.previousPos[1] * b + pos[1] * a;
    outPos[2] = this.previousPos[2] * b + pos[2] * a;
    // Normalised linear interpolation along the shorter arc: exact enough over 1/120 s.
    const p = this.previousQuat;
    const sign = p[0] * quat[0] + p[1] * quat[1] + p[2] * quat[2] + p[3] * quat[3] < 0 ? -1 : 1;
    let x = p[0] * b * sign + quat[0] * a;
    let y = p[1] * b * sign + quat[1] * a;
    let z = p[2] * b * sign + quat[2] * a;
    let w = p[3] * b * sign + quat[3] * a;
    const length = Math.hypot(x, y, z, w);
    if (length > 0) {
      x /= length;
      y /= length;
      z /= length;
      w /= length;
    } else {
      w = 1;
    }
    outQuat[0] = x;
    outQuat[1] = y;
    outQuat[2] = z;
    outQuat[3] = w;
  }

  /** Calls `listener` every time an aircraft has been placed (spawn, reset, respawn, aircraft swap). */
  onSpawn(listener: () => void): () => void {
    this.spawnListeners.add(listener);
    return () => this.spawnListeners.delete(listener);
  }

  // ---------------------------------------------------------------------------------------
  // Commands
  // ---------------------------------------------------------------------------------------

  setHandlingMode(mode: HandlingMode): void {
    this.handling = mode;
    flightStore.setState({ handlingMode: mode });
  }

  /**
   * Places the aircraft (see the file header). The simulation is held until the returned
   * promise resolves. A later call supersedes an unfinished one.
   */
  spawn(request: SpawnRequest): Promise<SpawnResult> {
    if (this.disposed) {
      return Promise.resolve(this.abandoned(request.mode));
    }
    const normalised = normaliseSpawn(request);
    this.supersedePending();

    const latRad = normalised.latDeg * DEG_TO_RAD;
    const lonRad = normalised.lonDeg * DEG_TO_RAD;
    const area = this.spawnArea(normalised);
    return new Promise<SpawnResult>((resolve) => {
      const pending: PendingSpawn = {
        request: normalised,
        area,
        startedMs: this.now(),
        loaded: false,
        resolve,
        lastSurveyMs: Number.NEGATIVE_INFINITY,
      };
      this.pending = pending;
      this.holding = true;

      const survey = this.survey(pending);
      const load = this.ground.ensureLoaded(latRad, lonRad, spawnAreaReachM(area) + 1_000);
      if (normalised.mode === 'air' && survey.known === survey.total) {
        // Everything needed is already in memory (a reset or a respawn where we just flew).
        this.release(pending, survey);
        return;
      }
      this.placeProvisionally(normalised, survey);
      flightStore.setState({ spawn: { phase: 'loading', progress: this.progressOf(survey), estimated: false } });
      void load.then(() => {
        pending.loaded = true;
      });
    });
  }

  /**
   * Parks the aircraft, hidden and held, where a coming spawn will put it, without loading
   * anything: the cameras and the world then start out looking at the right place. The engine
   * uses it before the world has chosen its terrain; follow up with `spawn`.
   */
  stage(request: SpawnRequest): void {
    this.supersedePending();
    this.holding = true;
    this.placeProvisionally(normaliseSpawn(request), { total: 0, known: 0, maxHeightM: null, centreHeightM: null });
  }

  /** Respawns in the air at the present position and heading (the R key, and after a crash). */
  reset(): Promise<SpawnResult> {
    const request = this.pending?.request;
    if (request !== undefined) {
      return this.spawn({ ...request, mode: 'air', aglM: DEFAULT_SPAWN_AGL_M });
    }
    this.readGeodetic();
    return this.spawn({
      latDeg: this.geodetic.lat * RAD_TO_DEG,
      lonDeg: this.geodetic.lon * RAD_TO_DEG,
      headingDeg: this.crashed ? this.crashHeadingDeg : this.headingDeg(),
      mode: 'air',
      aglM: DEFAULT_SPAWN_AGL_M,
    });
  }

  /**
   * Places the aircraft again where it is, keeping its height above the surface: used when the
   * world's terrain was replaced under it (open world <-> offline globe).
   */
  respawnInPlace(): Promise<SpawnResult> {
    const request = this.pending?.request;
    if (request !== undefined) {
      return this.spawn(request);
    }
    this.readGeodetic();
    const state = this.model.state;
    const agl = this.lastSurfaceHeightM === null ? DEFAULT_SPAWN_AGL_M : this.geodetic.height - this.lastSurfaceHeightM;
    return this.spawn({
      latDeg: this.geodetic.lat * RAD_TO_DEG,
      lonDeg: this.geodetic.lon * RAD_TO_DEG,
      headingDeg: this.crashed ? this.crashHeadingDeg : this.headingDeg(),
      mode: state.onGround && !this.crashed ? 'ground' : 'air',
      aglM: Math.max(agl, SWAP_MIN_AGL_M),
    });
  }

  /**
   * Changes the aircraft type. The new aircraft takes over the position and heading of the old
   * one: parked where it stood, or flying, trimmed at its own cruise-safe speed, at the same
   * altitude (raised to 150 m above the surface when lower).
   */
  setAircraft(id: AircraftId): void {
    if (id === this.model.spec.id || this.disposed) {
      return;
    }
    this.readGeodetic();
    const latDeg = this.geodetic.lat * RAD_TO_DEG;
    const lonDeg = this.geodetic.lon * RAD_TO_DEG;
    const headingDeg = this.crashed ? this.crashHeadingDeg : this.headingDeg();
    const wasOnGround = this.model.state.onGround && !this.crashed;
    const altM = this.geodetic.height;
    const wasCrashed = this.crashed;

    this.model = createFlightModel(id);
    this.planeRadiusM = groundPlaneRadius(this.model.spec);
    this.bones = buildBones(this.model.spec);
    this.hullWorld = new Float64Array(this.model.spec.geometry.hull.length * 3);
    this.hullPrevious = new Float64Array(this.hullWorld.length);
    this.configureControls();
    this.telemetry.aircraftId = id;
    flightStore.setState({ aircraftId: id });

    const pending = this.pending;
    if (pending !== null) {
      // Still waiting for the ground: the spawn in progress simply places the new type.
      pending.area = this.spawnArea(pending.request);
      this.placeProvisionally(pending.request, this.survey(pending));
      return;
    }
    if (wasCrashed) {
      void this.spawn({ latDeg, lonDeg, headingDeg, mode: 'air', aglM: DEFAULT_SPAWN_AGL_M });
      return;
    }
    const latRad = latDeg * DEG_TO_RAD;
    const lonRad = lonDeg * DEG_TO_RAD;
    const surface = this.ground.sampleHeight(latRad, lonRad, altM + GROUND_HEADROOM_M);
    if (wasOnGround && surface !== undefined) {
      this.placeOnGround(latDeg, lonDeg, headingDeg, surface);
    } else {
      const floor = surface === undefined ? altM : surface + SWAP_MIN_AGL_M;
      this.placeInAir(latDeg, lonDeg, headingDeg, Math.max(altM, floor));
    }
    this.afterPlacement();
  }

  // ---------------------------------------------------------------------------------------
  // Engine subsystem
  // ---------------------------------------------------------------------------------------

  fixedStep(dt: number): void {
    if (this.holding) {
      return;
    }
    const state = this.model.state;
    if (state.crashed !== null) {
      this.crashTimerS -= dt;
      if (this.crashTimerS <= 0) {
        void this.reset();
      }
      return;
    }

    this.capturePose();
    this.readGeodetic();
    this.stepsSinceGround += 1;
    const aboveSurface =
      this.lastSurfaceHeightM === null ? 0 : this.geodetic.height - this.lastSurfaceHeightM;
    if (aboveSurface < NEAR_GROUND_AGL_M || this.stepsSinceGround >= FAR_GROUND_INTERVAL) {
      this.refreshGround();
    }

    this.updateAirMass(this.geodetic.lat, this.geodetic.lon, this.geodetic.height, state.time);
    this.model.step(dt, this.controls.toInput(this.input), this.env, this.handling);
    this.stepIndex += 1;

    if (state.crashed === null && this.stepIndex % COLLISION_INTERVAL === 0) {
      this.checkCollisions();
    }
    if (state.crashed === null && this.stepIndex % LOOK_AHEAD_INTERVAL === 0) {
      this.lookAhead();
    }
    if (state.crashed !== null) {
      this.beginCrash(state.crashed);
    }
  }

  frame(): void {
    const pending = this.pending;
    if (pending !== null) {
      this.pollSpawn(pending);
    }
    this.refreshTelemetry();
  }

  /** Recomputes `telemetry` and `worldFocus` from the current state. */
  refreshTelemetry(): void {
    const telemetry = this.telemetry;
    const state = this.model.state;
    this.model.telemetry(this.env, telemetry);
    telemetry.parkingBrake = this.controls.parkingBrake;
    telemetry.gearLeverDown = this.controls.gearDown;
    telemetry.spoilerLever = this.controls.spoiler;
    telemetry.flightTimeS = state.time;
    telemetry.hazard = this.holding
      ? null
      : assessHazard({
          onGround: telemetry.onGround,
          crashed: telemetry.crashed !== null,
          aglM: telemetry.aglM,
          verticalSpeedMs: telemetry.verticalSpeedMs,
          speedMs: Math.hypot(telemetry.groundSpeedMs, telemetry.verticalSpeedMs),
          gearRetractable: this.model.spec.geometry.gearRetractable,
          gearPos: telemetry.gearPos,
          aheadDistanceM: this.aheadDistanceM,
          aheadSource: this.aheadSource,
          aheadRiseM: this.aheadRiseM,
        });

    const focus = this.worldFocus;
    focus.latRad = telemetry.latDeg * DEG_TO_RAD;
    focus.lonRad = telemetry.lonDeg * DEG_TO_RAD;
    focus.heightM = telemetry.altEllipsoidM;
    if (this.holding) {
      focus.velocityNED[0] = 0;
      focus.velocityNED[1] = 0;
      focus.velocityNED[2] = 0;
    } else {
      ecefVectorToNed(state.vel, focus.latRad, focus.lonRad, focus.velocityNED);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.supersedePending();
    this.spawnListeners.clear();
  }

  // ---------------------------------------------------------------------------------------
  // Ground and collision
  // ---------------------------------------------------------------------------------------

  /**
   * Sets the wind and turbulence the flight model flies in (see `AirMassSource`); null = still air.
   * Takes effect from the next simulation step.
   */
  setAirMass(source: AirMassSource | null): void {
    this.airMass = source;
    if (source === null) {
      this.env.windNED[0] = 0;
      this.env.windNED[1] = 0;
      this.env.windNED[2] = 0;
      this.env.turbulence = 0;
    }
  }

  /** The air-mass velocity (m/s NED) the aircraft is flying in. Read, never write. */
  get windNED(): Readonly<Vec3> {
    return this.env.windNED;
  }

  private updateAirMass(latRad: number, lonRad: number, heightM: number, timeS: number): void {
    if (this.airMass === null) {
      return;
    }
    const aglM = this.lastSurfaceHeightM === null ? null : heightM - this.lastSurfaceHeightM;
    this.airMass(latRad, lonRad, heightM, aglM, timeS, this.env);
  }

  private readGeodetic(): void {
    const { pos } = this.model.state;
    ecefToGeodetic(pos[0], pos[1], pos[2], this.geodetic);
  }

  /** Fetches the plane under the aircraft into the environment. Expects `geodetic` to be current. */
  private refreshGround(): void {
    const { lat, lon, height } = this.geodetic;
    const plane = this.ground.groundPlane(lat, lon, this.planeRadiusM, height + GROUND_HEADROOM_M);
    this.env.ground = plane;
    this.lastSurfaceHeightM = plane === null ? null : plane.height;
    this.stepsSinceGround = 0;
  }

  private checkCollisions(): void {
    const state = this.model.state;
    const hull = this.model.spec.geometry.hull;
    const world = this.hullWorld;
    const previous = this.hullPrevious;
    const point = this.scratchA;
    const tolerance = state.onGround ? TERRAIN_TOLERANCE_GROUND_M : TERRAIN_TOLERANCE_AIR_M;

    for (let i = 0; i < hull.length; i += 1) {
      quatRotate(state.quat, hull[i].pos, point);
      const x = state.pos[0] + point[0];
      const y = state.pos[1] + point[1];
      const z = state.pos[2] + point[2];
      world[i * 3] = x;
      world[i * 3 + 1] = y;
      world[i * 3 + 2] = z;

      // 1. Terrain under this point (terrain only: the limit excludes every other surface).
      ecefToGeodetic(x, y, z, this.pointGeodetic);
      const terrain = this.ground.sampleHeight(
        this.pointGeodetic.lat,
        this.pointGeodetic.lon,
        Number.NEGATIVE_INFINITY,
      );
      if (terrain !== undefined && this.pointGeodetic.height < terrain - tolerance) {
        this.model.crash('terrain');
        return;
      }

      // 2. Solids crossed since the last check.
      if (this.hullTracked) {
        const origin = this.scratchB;
        origin[0] = previous[i * 3];
        origin[1] = previous[i * 3 + 1];
        origin[2] = previous[i * 3 + 2];
        if (this.segmentHitsSolid(origin, x, y, z)) {
          this.model.crash('obstacle');
          return;
        }
      }
    }
    previous.set(world);
    this.hullTracked = true;

    // 3. Solids crossing the airframe between the hull points.
    for (const bone of this.bones) {
      const origin = this.scratchB;
      origin[0] = world[bone.from * 3];
      origin[1] = world[bone.from * 3 + 1];
      origin[2] = world[bone.from * 3 + 2];
      let x: number;
      let y: number;
      let z: number;
      if (bone.to >= 0) {
        x = world[bone.to * 3];
        y = world[bone.to * 3 + 1];
        z = world[bone.to * 3 + 2];
      } else {
        quatRotate(state.quat, bone.centre, point);
        x = state.pos[0] + point[0];
        y = state.pos[1] + point[1];
        z = state.pos[2] + point[2];
      }
      if (this.segmentHitsSolid(origin, x, y, z)) {
        this.model.crash('obstacle');
        return;
      }
    }
  }

  /** True when the segment from `origin` to (x, y, z) crosses a building, landmark or fixture solid. */
  private segmentHitsSolid(origin: Vec3, x: number, y: number, z: number): boolean {
    const direction = this.scratchDir;
    direction[0] = x - origin[0];
    direction[1] = y - origin[1];
    direction[2] = z - origin[2];
    const length = Math.hypot(direction[0], direction[1], direction[2]);
    if (!(length > 1e-4)) {
      return false;
    }
    return this.ground.raycast(origin, direction, length, false) !== null;
  }

  /** Casts along the velocity vector and remembers what is in the way (for the warnings). */
  private lookAhead(): void {
    const state = this.model.state;
    const speed = Math.hypot(state.vel[0], state.vel[1], state.vel[2]);
    this.aheadDistanceM = null;
    this.aheadSource = null;
    this.aheadRiseM = null;
    if (speed < 5 || state.onGround) {
      return;
    }
    const hit = this.ground.raycast(state.pos, state.vel, Math.min(speed * LOOK_AHEAD_S, MAX_LOOK_AHEAD_M));
    if (hit === null) {
      return;
    }
    this.aheadDistanceM = hit.distance;
    this.aheadSource = hit.source;
    if (this.lastSurfaceHeightM !== null) {
      ecefToGeodetic(hit.position[0], hit.position[1], hit.position[2], this.pointGeodetic);
      this.aheadRiseM = this.pointGeodetic.height - this.lastSurfaceHeightM;
    }
  }

  private beginCrash(reason: CrashReason): void {
    this.crashTimerS = CRASH_OVERLAY_S;
    // The model zeroes the wreck's velocity but keeps its attitude: remember where it pointed.
    this.crashHeadingDeg = this.headingDeg();
    this.capturePose();
    this.controls.centre();
    this.aheadDistanceM = null;
    flightStore.setState((previous) => ({ crash: reason, crashCount: previous.crashCount + 1 }));
  }

  // ---------------------------------------------------------------------------------------
  // Spawning
  // ---------------------------------------------------------------------------------------

  private spawnArea(request: Required<SpawnRequest>): SpawnArea {
    if (request.mode === 'ground') {
      return GROUND_SPAWN_AREA;
    }
    return airSpawnArea(cruiseSafeSpeedMs(this.model.spec, request.aglM));
  }

  private survey(pending: PendingSpawn): SpawnSurvey {
    const { request, area } = pending;
    return surveySpawnArea(
      (latRad, lonRad) => this.ground.sampleHeight(latRad, lonRad),
      request.latDeg * DEG_TO_RAD,
      request.lonDeg * DEG_TO_RAD,
      request.headingDeg * DEG_TO_RAD,
      area,
    );
  }

  private progressOf(survey: SpawnSurvey): number {
    return survey.total === 0 ? 0 : survey.known / survey.total;
  }

  private pollSpawn(pending: PendingSpawn): void {
    const now = this.now();
    const timedOut = now - pending.startedMs >= SPAWN_TIMEOUT_MS;
    if (pending.loaded || timedOut) {
      this.release(pending, this.survey(pending));
      return;
    }
    if (now - pending.lastSurveyMs >= 250) {
      pending.lastSurveyMs = now;
      const progress = this.progressOf(this.survey(pending));
      if (Math.abs(progress - flightStore.getState().spawn.progress) >= 0.01) {
        flightStore.setState({ spawn: { phase: 'loading', progress, estimated: false } });
      }
    }
  }

  /** Until the ground is known: park the model at a plausible height so cameras and the world have a focus. */
  private placeProvisionally(request: Required<SpawnRequest>, survey: SpawnSurvey): void {
    const base = survey.maxHeightM ?? geoidUndulation(request.latDeg, request.lonDeg);
    this.env.ground = null;
    this.lastSurfaceHeightM = null;
    const agl = request.mode === 'ground' ? 3 : request.aglM;
    this.placeInAir(request.latDeg, request.lonDeg, request.headingDeg, base + agl);
    this.capturePose();
    this.refreshTelemetry();
  }

  private release(pending: PendingSpawn, survey: SpawnSurvey): void {
    if (this.pending !== pending) {
      return;
    }
    this.pending = null;
    const { request } = pending;
    const centre = survey.centreHeightM;
    const estimated = centre === null;
    let mode = request.mode;
    let groundHeightM: number | null;

    if (mode === 'ground' && centre !== null) {
      groundHeightM = centre;
      this.placeOnGround(request.latDeg, request.lonDeg, request.headingDeg, centre);
    } else {
      // Unknown ground cannot be stood on: start in the air instead.
      const agl = mode === 'ground' ? DEFAULT_SPAWN_AGL_M : request.aglM;
      mode = 'air';
      groundHeightM = survey.maxHeightM;
      const base = groundHeightM ?? geoidUndulation(request.latDeg, request.lonDeg);
      this.placeInAir(request.latDeg, request.lonDeg, request.headingDeg, base + agl);
    }
    this.afterPlacement();
    flightStore.setState({ spawn: { phase: 'ready', progress: 1, estimated }, crash: null });
    this.readGeodetic();
    pending.resolve({ released: true, mode, estimated, groundHeightM, altM: this.geodetic.height });
  }

  /** Flying, trimmed, at a cruise-safe speed. `altM` is the ellipsoidal height of the centre of gravity. */
  private placeInAir(latDeg: number, lonDeg: number, headingDeg: number, altM: number): void {
    const latRad = latDeg * DEG_TO_RAD;
    const lonRad = lonDeg * DEG_TO_RAD;
    this.env.ground = this.ground.groundPlane(latRad, lonRad, this.planeRadiusM, altM + GROUND_HEADROOM_M);
    this.lastSurfaceHeightM = this.env.ground === null ? null : this.env.ground.height;
    // The aircraft starts moving with the air mass, so the wind must be known before the reset.
    this.updateAirMass(latRad, lonRad, altM, this.model.state.time);
    const altMslM = altM - geoidUndulation(latDeg, lonDeg);
    const levers = this.model.reset(
      { latDeg, lonDeg, altM, headingDeg, speedMs: cruiseSafeSpeedMs(this.model.spec, altMslM), onGround: false },
      this.env,
    );
    this.controls.adopt(levers, false);
  }

  /** Parked on the surface at `surfaceM` (ellipsoidal), parking brake set, engine idling. */
  private placeOnGround(latDeg: number, lonDeg: number, headingDeg: number, surfaceM: number): void {
    const latRad = latDeg * DEG_TO_RAD;
    const lonRad = lonDeg * DEG_TO_RAD;
    this.env.ground = this.ground.groundPlane(latRad, lonRad, this.planeRadiusM, surfaceM + GROUND_HEADROOM_M);
    this.lastSurfaceHeightM = surfaceM;
    this.updateAirMass(latRad, lonRad, surfaceM, this.model.state.time);
    const levers = this.model.reset(
      { latDeg, lonDeg, altM: surfaceM, headingDeg, speedMs: 0, onGround: true },
      this.env,
    );
    this.controls.adopt(levers, true);
  }

  private afterPlacement(): void {
    this.holding = false;
    this.hullTracked = false;
    this.stepsSinceGround = 0;
    this.crashTimerS = 0;
    this.aheadDistanceM = null;
    this.aheadSource = null;
    this.aheadRiseM = null;
    this.capturePose();
    this.refreshTelemetry();
    flightStore.setState({ crash: null });
    for (const listener of this.spawnListeners) {
      listener();
    }
  }

  private supersedePending(): void {
    const pending = this.pending;
    if (pending !== null) {
      this.pending = null;
      pending.resolve(this.abandoned(pending.request.mode));
    }
  }

  private abandoned(mode: 'air' | 'ground'): SpawnResult {
    this.readGeodetic();
    return { released: false, mode, estimated: false, groundHeightM: null, altM: this.geodetic.height };
  }

  // ---------------------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------------------

  private configureControls(): void {
    const spec = this.model.spec;
    this.controls.configure({
      flapDetents: spec.flaps.length,
      gearRetractable: spec.geometry.gearRetractable,
      hasSpoilers: spec.hasSpoilers,
    });
  }

  /** Copies the current state into the "previous" pose (both poses equal: no interpolation jump). */
  private capturePose(): void {
    const { pos, quat } = this.model.state;
    this.previousPos[0] = pos[0];
    this.previousPos[1] = pos[1];
    this.previousPos[2] = pos[2];
    this.previousQuat[0] = quat[0];
    this.previousQuat[1] = quat[1];
    this.previousQuat[2] = quat[2];
    this.previousQuat[3] = quat[3];
  }

  /** True heading of the airframe, degrees. Expects `geodetic` to be current. */
  private headingDeg(): number {
    eulerFromBodyToEcefQuat(this.model.state.quat, this.geodetic.lat, this.geodetic.lon, this.euler);
    return wrap360(this.euler.heading * RAD_TO_DEG);
  }
}

/** Speed up to which the keyboard gives full deflection with realistic handling: 1.5 x the clean stall speed. */
export function keyboardReferenceSpeedMs(spec: AircraftSpec): number {
  return 1.5 * cleanStallCasMs(spec);
}

/** The spawn the game starts with: on the fixture runway in the fixture world, else airborne south of the Statue of Liberty. */
export function defaultSpawn(fixtureWorld: boolean): SpawnRequest {
  if (fixtureWorld) {
    return { latDeg: 10, lonDeg: -30, headingDeg: 90, mode: 'ground' };
  }
  const start = geodesicDirect(40.6892, -74.0445, 180, 3_000);
  return { latDeg: start.latDeg, lonDeg: start.lonDeg, headingDeg: 0, mode: 'air', aglM: DEFAULT_SPAWN_AGL_M };
}
