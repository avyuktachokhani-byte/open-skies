/**
 * Draws the player's aircraft: the generated exterior GLB of the current type as a Cesium
 * `Model` primitive, posed every frame from the interpolated simulation state, with its moving
 * parts (propellers, landing gear, flaps, ailerons, elevators, rudder, spoilers) driven from
 * the live `SimState`. Fighters move every surface by mixed commands, open their nozzle petals
 * with `Telemetry.nozzle` and show the afterburner flame while `Telemetry.afterburner` is lit
 * (fighterPose.ts).
 *
 * Frames
 * ------
 * The glTF frame is +Y up, +Z to the nose, +X to the left wing (src/data/modelManifest.ts).
 * Cesium converts a glTF to its own model frame on load (up axis Y -> Z, forward axis Z -> X),
 * which makes the model frame  X = nose, Y = left wing, Z = up.  The simulation's body frame
 * is x = nose, y = right wing, z = down, so  model = (body.x, -body.y, -body.z)  and
 *     modelMatrix = translate(position) * R(body -> ECEF) * diag(1, -1, -1).
 * Node animation happens in the glTF's own frame, so the manifest's pivots and axes are used
 * as they are: node.matrix = originalMatrix * rotation(axis, angle).
 */
import {
  Cartesian3,
  Matrix3,
  Matrix4,
  Model,
  Quaternion,
  ShadowMode,
  type ModelNode,
  type Scene,
} from 'cesium';
import {
  AIRCRAFT_MODELS,
  type AircraftModelManifest,
  type ModelHinge,
  type ModelNozzle,
  type ModelSurface,
  type ModelVec3,
} from '@/data/modelManifest';
import { quatToMatrix } from '@/lib/geo/attitude';
import type { Mat3 } from '@/lib/geo/wgs84';
import type { AircraftId, Quat, Vec3 } from '@/sim/types';
import { flightStore } from '@/state/flightStore';
import type { EngineSubsystem } from '../Engine';
import type { FlightSystem } from '../flight/FlightSystem';
import { flapDegrees, modelMatrixColumns, propVisualStep } from './aircraftPose';
import { canopyOpening, flameState, nozzlePetalDeg, surfaceAngleDeg, type FlameState, type SurfaceCommands } from './fighterPose';

const DEG = Math.PI / 180;
/** A part is re-posed only when its angle moved by more than this (radians). */
const ANGLE_EPSILON = 1e-4;

interface AnimatedPart {
  node: ModelNode;
  axis: Cartesian3;
  /** Angle last applied, radians. */
  applied: number;
}

/** A nozzle: its petals and the afterburner flame node (scaled, shown only while lit). */
export interface BoundNozzle {
  nozzle: ModelNozzle;
  petals: AnimatedPart[];
  flame: ModelNode | null;
  /** Flame scale last applied (length, radius); NaN forces the first write. */
  flameLength: number;
  flameRadius: number;
}

/** The fighter parts of a loaded model. */
export interface BoundFighter {
  surfaces: (AnimatedPart & { surface: ModelSurface })[];
  nozzles: BoundNozzle[];
  canopy: (AnimatedPart & { hinge: ModelHinge }) | null;
}

interface LoadedAircraft {
  id: AircraftId;
  model: Model;
  manifest: AircraftModelManifest;
  props: AnimatedPart[];
  gear: (AnimatedPart & { retractAngle: number })[];
  flaps: (AnimatedPart & { hinge: ModelHinge })[];
  /** `side` is +1 for the left wing (model +X), -1 for the right. */
  ailerons: (AnimatedPart & { hinge: ModelHinge; side: number })[];
  elevators: (AnimatedPart & { hinge: ModelHinge })[];
  rudder: (AnimatedPart & { hinge: ModelHinge }) | null;
  spoilers: (AnimatedPart & { hinge: ModelHinge })[];
  fighter: BoundFighter | null;
}

/** Binds the fighter block of a manifest; the flame starts hidden. Exported for the remote renderer. */
export function bindFighter(
  manifest: AircraftModelManifest,
  part: (name: string, axis: ModelVec3) => AnimatedPart | null,
  node: (name: string) => ModelNode | null,
): BoundFighter | null {
  const fighter = manifest.fighter;
  if (fighter === undefined) {
    return null;
  }
  const surfaces: (AnimatedPart & { surface: ModelSurface })[] = [];
  for (const surface of fighter.surfaces) {
    const base = part(surface.node, surface.axis);
    if (base !== null) surfaces.push({ ...base, surface });
  }
  const nozzles = fighter.nozzles.map((nozzle): BoundNozzle => {
    const flame = node(nozzle.flame.node);
    if (flame !== null) flame.show = false;
    return {
      nozzle,
      petals: nozzle.petals.map((petal) => part(petal.node, petal.axis)).filter((p): p is AnimatedPart => p !== null),
      flame,
      flameLength: Number.NaN,
      flameRadius: Number.NaN,
    };
  });
  const canopyBase = part(fighter.canopy.node, fighter.canopy.axis);
  return { surfaces, nozzles, canopy: canopyBase === null ? null : { ...canopyBase, hinge: fighter.canopy } };
}

/** Writes a flame state into a nozzle's flame node (only when it changed). */
export function applyFlame(nozzle: BoundNozzle, flame: FlameState, scratch: Matrix4, scale: Cartesian3): void {
  const node = nozzle.flame;
  if (node === null) {
    return;
  }
  if (node.show !== flame.show) {
    node.show = flame.show;
  }
  if (!flame.show || (Math.abs(flame.length - nozzle.flameLength) < 1e-3 && Math.abs(flame.radius - nozzle.flameRadius) < 1e-3)) {
    return;
  }
  nozzle.flameLength = flame.length;
  nozzle.flameRadius = flame.radius;
  scale.x = flame.radius;
  scale.y = flame.radius;
  scale.z = flame.length;
  node.matrix = Matrix4.multiplyByScale(node.originalMatrix, scale, scratch);
}

function toCartesian(vector: ModelVec3): Cartesian3 {
  return Cartesian3.normalize(new Cartesian3(vector[0], vector[1], vector[2]), new Cartesian3());
}

export class AircraftRenderer implements EngineSubsystem {
  readonly name = 'aircraft';

  private current: LoadedAircraft | null = null;
  /** A model that was added to the scene and is not ready yet. */
  private loading: Model | null = null;
  private wantedId: AircraftId | null = null;
  private loadGeneration = 0;
  private visible = true;
  private disposed = false;
  private propAngle = 0;
  /** Highest propeller speed seen for the current type (the manifest does not carry a rated speed). */
  private propMaxRpm = 2_700;

  private readonly pos: Vec3 = [0, 0, 0];
  private readonly quat: Quat = [0, 0, 0, 1];
  private readonly rotation: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  /** The model matrix being built, column-major. */
  private readonly columns: number[] = new Array<number>(16).fill(0);
  private readonly scratchQuaternion = new Quaternion();
  private readonly scratchRotation = new Matrix3();
  private readonly scratchMatrix = new Matrix4();
  private readonly scratchScale = new Cartesian3();
  private readonly commands: SurfaceCommands = { pitch: 0, roll: 0, yaw: 0, flapDeg: 0, speedbrake: 0, lefDeg: 0 };

  constructor(
    private readonly scene: Scene,
    private readonly flight: FlightSystem,
  ) {}

  /** The Cesium model on screen, or null while it is loading. */
  get model(): Model | null {
    return this.current?.model ?? null;
  }

  /** Bounding radius of the current aircraft type, metres (from the manifest; known before the model loads). */
  get boundingRadiusM(): number {
    return AIRCRAFT_MODELS[this.wantedId ?? this.flight.aircraftId].boundingRadiusM;
  }

  /** Shows or hides the aircraft (the cockpit view hides the player's own exterior). */
  setVisible(visible: boolean): void {
    this.visible = visible;
  }

  /** Loads and shows the exterior model of a type, replacing the current one. */
  setAircraft(id: AircraftId): void {
    if (this.disposed || id === this.wantedId) {
      return;
    }
    this.wantedId = id;
    const generation = (this.loadGeneration += 1);
    this.unload();
    flightStore.setState({ modelStatus: 'loading' });
    const manifest = AIRCRAFT_MODELS[id];

    const fail = (error: unknown) => {
      if (generation === this.loadGeneration && !this.disposed) {
        console.error(`The 3D model of the aircraft (${manifest.url}) could not be loaded.`, error);
        flightStore.setState({ modelStatus: 'failed' });
      }
    };

    Model.fromGltfAsync({
      url: manifest.url,
      show: false,
      // Cast and receive: the aircraft shades itself and throws a shadow on the ground
      // wherever the quality tier has the shadow map on.
      shadows: ShadowMode.ENABLED,
      allowPicking: false,
      // Small models: create the GPU resources at once instead of over several frames.
      asynchronous: false,
      incrementallyLoadTextures: false,
    })
      .then((model) => {
        if (generation !== this.loadGeneration || this.disposed) {
          model.destroy();
          return;
        }
        this.scene.primitives.add(model);
        // Kept so that a swap before the model is ready can still remove it.
        this.loading = model;
        model.errorEvent.addEventListener(fail);
        model.readyEvent.addEventListener(() => {
          if (generation !== this.loadGeneration || this.disposed) {
            return;
          }
          this.current = this.bind(id, model, manifest);
          this.propMaxRpm = 2_700;
          flightStore.setState({ modelStatus: 'ready' });
        });
      })
      .catch(fail);
  }

  frame(dtReal: number, alpha: number): void {
    const aircraft = this.current;
    if (aircraft === null) {
      return;
    }
    const show = this.visible && !this.flight.spawning;
    if (aircraft.model.show !== show) {
      aircraft.model.show = show;
    }
    if (!show) {
      return;
    }

    this.flight.renderPose(alpha, this.pos, this.quat);
    modelMatrixColumns(quatToMatrix(this.quat, this.rotation), this.pos, this.columns);
    // Written into the model's own matrix: Cesium compares it with its copy every frame.
    Matrix4.unpack(this.columns, 0, aircraft.model.modelMatrix);

    this.animate(aircraft, dtReal);
  }

  dispose(): void {
    this.disposed = true;
    this.loadGeneration += 1;
    this.unload();
  }

  // ---------------------------------------------------------------------------------------

  private unload(): void {
    for (const model of [this.current?.model, this.loading]) {
      if (model !== undefined && model !== null && !model.isDestroyed()) {
        // `remove` destroys the primitive (PrimitiveCollection.destroyPrimitives defaults to true).
        if (!this.scene.isDestroyed() && this.scene.primitives.contains(model)) {
          this.scene.primitives.remove(model);
        } else {
          model.destroy();
        }
      }
    }
    this.current = null;
    this.loading = null;
  }

  /** Looks up every animated node named in the manifest. Missing nodes are reported once and skipped. */
  private bind(id: AircraftId, model: Model, manifest: AircraftModelManifest): LoadedAircraft {
    const missing: string[] = [];
    const part = (name: string, axis: ModelVec3): AnimatedPart | null => {
      const node = model.getNode(name) as ModelNode | undefined;
      if (node === undefined) {
        missing.push(name);
        return null;
      }
      return { node, axis: toCartesian(axis), applied: 0 };
    };
    const plainNode = (name: string): ModelNode | null => {
      const node = model.getNode(name) as ModelNode | undefined;
      if (node === undefined) {
        missing.push(name);
        return null;
      }
      return node;
    };
    const hinged = (hinge: ModelHinge) => {
      const base = part(hinge.node, hinge.axis);
      return base === null ? null : { ...base, hinge };
    };
    const present = <T>(items: (T | null)[]): T[] => items.filter((item): item is T => item !== null);

    const loaded: LoadedAircraft = {
      id,
      model,
      manifest,
      props: present(manifest.props.map((prop) => part(prop.node, prop.axis))),
      gear: present(
        manifest.gear.map((leg) => {
          const base = part(leg.node, leg.retractAxis);
          return base === null ? null : { ...base, retractAngle: leg.retractAngleDeg * DEG };
        }),
      ),
      flaps: present(manifest.flaps.map(hinged)),
      ailerons: present(
        manifest.ailerons.map((hinge) => {
          const base = hinged(hinge);
          return base === null ? null : { ...base, side: hinge.pivot[0] >= 0 ? 1 : -1 };
        }),
      ),
      elevators: present(manifest.elevators.map(hinged)),
      // A fighter's `rudder` repeats one of its mixed surfaces, which the fighter block drives.
      rudder: manifest.fighter === undefined ? hinged(manifest.rudder) : null,
      spoilers: present(manifest.spoilers.map(hinged)),
      fighter: bindFighter(manifest, part, plainNode),
    };
    if (missing.length > 0) {
      console.warn(`Aircraft model ${manifest.url} has no node named: ${missing.join(', ')}. Those parts will not move.`);
    }
    this.loading = null;
    return loaded;
  }

  private animate(aircraft: LoadedAircraft, dtReal: number): void {
    const state = this.flight.state;
    const spec = this.flight.spec;
    if (spec.id !== aircraft.id) {
      // The flight model was swapped and the matching exterior is still loading.
      return;
    }

    // Propellers (a fighter has none: its engine shows in the nozzle and the flame).
    if (aircraft.props.length > 0) {
      const rpm = state.crashed === null ? this.flight.telemetry.engineRpm : 0;
      this.propMaxRpm = Math.max(this.propMaxRpm, rpm);
      this.propAngle = (this.propAngle + propVisualStep(rpm, this.propMaxRpm, dtReal)) % (2 * Math.PI);
      for (const prop of aircraft.props) {
        this.rotate(prop, this.propAngle);
      }
    }

    // Landing gear: rest pose is down; retractAngle stows it.
    for (const leg of aircraft.gear) {
      this.rotate(leg, leg.retractAngle * (1 - state.gearPos));
    }

    const flapDeg = flapDegrees(spec, state.flapPos);
    for (const flap of aircraft.flaps) {
      this.rotate(flap, Math.min(Math.max(flapDeg, flap.hinge.minDeg), flap.hinge.maxDeg) * DEG);
    }

    // Roll right (aileron > 0): left aileron trailing edge down (+), right one up (-).
    for (const aileron of aircraft.ailerons) {
      const command = state.aileron * aileron.side;
      const travel = command >= 0 ? aileron.hinge.maxDeg : -aileron.hinge.minDeg;
      this.rotate(aileron, command * travel * DEG);
    }

    // Nose up (elevator > 0) is trailing edge up, a negative hinge angle.
    for (const elevator of aircraft.elevators) {
      const travel = state.elevator >= 0 ? -elevator.hinge.minDeg : elevator.hinge.maxDeg;
      this.rotate(elevator, -state.elevator * travel * DEG);
    }

    if (aircraft.rudder !== null) {
      const { hinge } = aircraft.rudder;
      const travel = state.rudder >= 0 ? hinge.maxDeg : -hinge.minDeg;
      this.rotate(aircraft.rudder, state.rudder * travel * DEG);
    }

    for (const spoiler of aircraft.spoilers) {
      this.rotate(spoiler, state.spoilerPos * spoiler.hinge.maxDeg * DEG);
    }

    if (aircraft.fighter !== null) {
      this.animateFighter(aircraft.fighter, flapDeg);
    }
  }

  private animateFighter(fighter: BoundFighter, flapDeg: number): void {
    const state = this.flight.state;
    const telemetry = this.flight.telemetry;
    const c = this.commands;
    c.pitch = state.elevator;
    c.roll = state.aileron;
    c.yaw = state.rudder;
    c.flapDeg = flapDeg;
    c.speedbrake = state.spoilerPos;
    // Leading-edge flaps follow the flight-control computer's schedule; at rest when it reports none.
    c.lefDeg = telemetry.lefDeg ?? 0;
    for (const s of fighter.surfaces) {
      this.rotate(s, surfaceAngleDeg(s.surface, c) * DEG);
    }
    const running = state.crashed === null;
    const flame = flameState(running ? telemetry.afterburner : 'off', telemetry.afterburnerFraction, state.time);
    for (const n of fighter.nozzles) {
      const petal = nozzlePetalDeg(n.nozzle, telemetry.nozzle) * DEG;
      for (const p of n.petals) {
        this.rotate(p, petal);
      }
      applyFlame(n, flame, this.scratchMatrix, this.scratchScale);
    }
    if (fighter.canopy !== null) {
      const open = canopyOpening(state.onGround, telemetry.groundSpeedMs, running ? telemetry.engineRpm : 0);
      this.rotate(fighter.canopy, open * fighter.canopy.hinge.maxDeg * DEG);
    }
  }

  /** True while the afterburner flame of the player's aircraft is drawn (tests). */
  get afterburnerFlameShown(): boolean {
    return this.current?.fighter?.nozzles.some((n) => n.flame?.show === true) ?? false;
  }

  /** Sets a part to `angle` radians about its hinge axis (relative to its rest pose). */
  private rotate(part: AnimatedPart, angle: number): void {
    if (Math.abs(angle - part.applied) < ANGLE_EPSILON) {
      return;
    }
    part.applied = angle;
    Quaternion.fromAxisAngle(part.axis, angle, this.scratchQuaternion);
    Matrix3.fromQuaternion(this.scratchQuaternion, this.scratchRotation);
    // The setter copies the matrix, so one scratch matrix serves every part.
    part.node.matrix = Matrix4.multiplyByMatrix3(part.node.originalMatrix, this.scratchRotation, this.scratchMatrix);
  }
}
