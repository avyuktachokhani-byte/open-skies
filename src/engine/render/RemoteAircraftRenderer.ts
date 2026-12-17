/**
 * Draws the other players' aircraft: for each one, the generated exterior GLB of the type that
 * player flies (public/models/<id>.glb, the same models as the player's own aircraft) as a
 * Cesium `Model`, posed every frame from the interpolated network state. Landing gear, flaps and
 * propellers move with the transmitted gear position, flap position and thrust lever; the
 * protocol carries no control-surface or spoiler positions, so those stay at rest. A fighter's
 * afterburner flame burns while its lever is beyond the type's MIL detent and its nozzle follows
 * the lever (fighterPose.remoteEngineState).
 *
 * Frames are those of AircraftRenderer (see its header and aircraftPose.ts):
 *     modelMatrix = translate(position) * R(body -> ECEF) * diag(1, -1, -1).
 *
 * The multiplayer system decides which aircraft are drawn (the nearest MAX_REMOTE_DRAWN); the
 * models of the others stay loaded but hidden, and a model is destroyed when its player leaves.
 */
import {
  Cartesian2,
  Cartesian3,
  Matrix3,
  Matrix4,
  Model,
  Quaternion,
  SceneTransforms,
  ShadowMode,
  type ModelNode,
  type Scene,
} from 'cesium';
import { AIRCRAFT_MODELS, type AircraftModelManifest, type ModelHinge, type ModelVec3 } from '@/data/modelManifest';
import { bodyToEcefQuat, quatToMatrix } from '@/lib/geo/attitude';
import { geodeticToEcef } from '@/lib/geo/ecef';
import { ellipsoidNormal } from '@/lib/geo/frames';
import type { Mat3 } from '@/lib/geo/wgs84';
import { AIRCRAFT } from '@/sim/aircraft';
import type { AircraftId, Quat, Vec3 } from '@/sim/types';
import { applyFlame, bindFighter, type BoundFighter } from './AircraftRenderer';
import { flapDegrees, modelMatrixColumns, propVisualStep } from './aircraftPose';
import { flameState, NEUTRAL_COMMANDS, nozzlePetalDeg, remoteEngineState, surfaceAngleDeg } from './fighterPose';

/** Most remote aircraft drawn at once (the nearest ones). */
export const MAX_REMOTE_DRAWN = 15;
/**
 * A remote aircraft is never drawn smaller than this on screen (CSS px), so a friend some
 * kilometres away is still a recognisable shape rather than a single pixel.
 */
export const REMOTE_MIN_PIXEL_SIZE = 20;
/** Upper limit of that enlargement, times the real size. */
const REMOTE_MAX_SCALE = 300;
/** Propeller speed drawn for a lever at idle and at full, RPM (the protocol carries the lever, not the RPM). */
const PROP_IDLE_RPM = 700;
const PROP_FULL_RPM = 2_600;

const DEG = Math.PI / 180;
const ANGLE_EPSILON = 1e-4;

/** One aircraft to draw this frame. */
export interface RemoteAircraftDraw {
  id: string;
  aircraft: AircraftId;
  latDeg: number;
  lonDeg: number;
  /** Ellipsoidal height of the CG, metres. */
  altM: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  /** 0 = up, 1 = down. */
  gear: number;
  /** 0 = up, 1 = full. */
  flaps: number;
  throttle: number;
}

interface Part {
  node: ModelNode;
  axis: Cartesian3;
  applied: number;
}

interface BoundParts {
  props: Part[];
  gear: (Part & { retractAngle: number })[];
  flaps: (Part & { hinge: ModelHinge })[];
  fighter: BoundFighter | null;
}

interface RemoteModel {
  id: string;
  aircraft: AircraftId;
  /** Added to the scene; null until the glTF has been fetched. */
  model: Model | null;
  /** Set once the model is ready to draw. */
  parts: BoundParts | null;
  propAngle: number;
}

function axisOf(vector: ModelVec3): Cartesian3 {
  return Cartesian3.normalize(new Cartesian3(vector[0], vector[1], vector[2]), new Cartesian3());
}

export class RemoteAircraftRenderer {
  private readonly models = new Map<string, RemoteModel>();
  private readonly failedUrls = new Set<string>();
  private disposed = false;
  private visible = true;

  private readonly pos: Vec3 = [0, 0, 0];
  private readonly quat: Quat = [0, 0, 0, 1];
  private readonly rotation: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  private readonly columns: number[] = new Array<number>(16).fill(0);
  private readonly up: Vec3 = [0, 0, 0];
  private readonly scratchQuaternion = new Quaternion();
  private readonly scratchRotation = new Matrix3();
  private readonly scratchMatrix = new Matrix4();
  private readonly scratchCartesian = new Cartesian3();
  private readonly scratchWindow = new Cartesian2();
  private readonly scratchScale = new Cartesian3();
  private readonly fighterCommands = { ...NEUTRAL_COMMANDS };
  /** Seconds since this renderer started (drives the flame flicker). */
  private clock = 0;

  constructor(private readonly scene: Scene) {}

  /** Hides every remote aircraft while false (tests compare pictures with and without them). */
  setVisible(visible: boolean): void {
    this.visible = visible;
  }

  /** The Cesium model drawn for a player, or null while it loads (tests). */
  modelOf(id: string): Model | null {
    const entry = this.models.get(id);
    return entry?.parts ? entry.model : null;
  }

  /** True when the player's model is loaded and shown this frame. */
  isShown(id: string): boolean {
    const model = this.modelOf(id);
    return model !== null && model.show;
  }

  /**
   * Draws exactly the aircraft in `draws` (the caller keeps the list at MAX_REMOTE_DRAWN or
   * fewer); every other loaded model is hidden this frame.
   */
  update(draws: readonly RemoteAircraftDraw[], dtReal: number): void {
    if (this.disposed) {
      return;
    }
    this.clock += dtReal;
    const drawn = new Set<string>();
    for (const draw of draws.slice(0, MAX_REMOTE_DRAWN)) {
      drawn.add(draw.id);
      const entry = this.ensure(draw.id, draw.aircraft);
      if (entry.model === null || entry.parts === null) {
        continue;
      }
      if (entry.model.show !== this.visible) {
        entry.model.show = this.visible;
      }
      this.pose(entry, draw, dtReal);
    }
    for (const [id, entry] of this.models) {
      if (!drawn.has(id) && entry.model !== null && entry.model.show) {
        entry.model.show = false;
      }
    }
  }

  /** Forgets a player (they left): their model is destroyed. */
  remove(id: string): void {
    const entry = this.models.get(id);
    if (entry !== undefined) {
      this.destroy(entry);
      this.models.delete(id);
    }
  }

  /** Removes every model whose player is not in `ids`. */
  retain(ids: ReadonlySet<string>): void {
    for (const id of [...this.models.keys()]) {
      if (!ids.has(id)) {
        this.remove(id);
      }
    }
  }

  /**
   * Window position (CSS px) of the point `aboveM` metres straight up from a geodetic position,
   * or null when it is behind the camera. Also reports whether the point is in front of the camera.
   */
  project(
    latDeg: number,
    lonDeg: number,
    altM: number,
    aboveM: number,
  ): { screen: { x: number; y: number } | null; inFront: boolean; cameraDistanceM: number } {
    const lat = latDeg * DEG;
    const lon = lonDeg * DEG;
    geodeticToEcef(lat, lon, altM, this.pos);
    ellipsoidNormal(lat, lon, this.up);
    const point = this.scratchCartesian;
    point.x = this.pos[0] + this.up[0] * aboveM;
    point.y = this.pos[1] + this.up[1] * aboveM;
    point.z = this.pos[2] + this.up[2] * aboveM;
    const camera = this.scene.camera;
    const eye = camera.positionWC;
    const direction = camera.directionWC;
    const dx = this.pos[0] - eye.x;
    const dy = this.pos[1] - eye.y;
    const dz = this.pos[2] - eye.z;
    const inFront = dx * direction.x + dy * direction.y + dz * direction.z > 0;
    const window = SceneTransforms.worldToWindowCoordinates(this.scene, point, this.scratchWindow);
    return {
      screen: window === undefined ? null : { x: window.x, y: window.y },
      inFront,
      cameraDistanceM: Math.hypot(dx, dy, dz),
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.models.values()) {
      this.destroy(entry);
    }
    this.models.clear();
  }

  // ---------------------------------------------------------------------------------------

  /** The entry for a player with the model of `aircraft`, starting the load when needed. */
  private ensure(id: string, aircraft: AircraftId): RemoteModel {
    const existing = this.models.get(id);
    if (existing !== undefined && existing.aircraft === aircraft) {
      return existing;
    }
    if (existing !== undefined) {
      // The player changed aircraft.
      this.destroy(existing);
    }
    const entry: RemoteModel = { id, aircraft, model: null, parts: null, propAngle: 0 };
    this.models.set(id, entry);
    this.load(entry, AIRCRAFT_MODELS[aircraft]);
    return entry;
  }

  private load(entry: RemoteModel, manifest: AircraftModelManifest): void {
    if (this.failedUrls.has(manifest.url)) {
      return;
    }
    // Superseded when the player left or changed aircraft while the model was loading.
    const current = () => !this.disposed && this.models.get(entry.id) === entry;
    const fail = (error: unknown) => {
      if (!this.failedUrls.has(manifest.url)) {
        this.failedUrls.add(manifest.url);
        console.error(`The 3D model of another player's aircraft (${manifest.url}) could not be loaded.`, error);
      }
    };
    Model.fromGltfAsync({
      url: manifest.url,
      show: false,
      shadows: ShadowMode.ENABLED,
      allowPicking: false,
      asynchronous: false,
      incrementallyLoadTextures: false,
      minimumPixelSize: REMOTE_MIN_PIXEL_SIZE,
      maximumScale: REMOTE_MAX_SCALE,
    })
      .then((model) => {
        if (!current() || this.scene.isDestroyed()) {
          model.destroy();
          return;
        }
        this.scene.primitives.add(model);
        entry.model = model;
        model.errorEvent.addEventListener(fail);
        model.readyEvent.addEventListener(() => {
          if (current() && entry.model === model) {
            entry.parts = this.bind(model, manifest);
          }
        });
      })
      .catch(fail);
  }

  private destroy(entry: RemoteModel): void {
    const model = entry.model;
    entry.model = null;
    entry.parts = null;
    if (model === null || model.isDestroyed()) {
      return;
    }
    if (!this.scene.isDestroyed() && this.scene.primitives.contains(model)) {
      // Removing destroys the primitive (PrimitiveCollection.destroyPrimitives defaults to true).
      this.scene.primitives.remove(model);
    } else {
      model.destroy();
    }
  }

  /** The animated nodes of a loaded model that the network state can drive. */
  private bind(model: Model, manifest: AircraftModelManifest): BoundParts {
    const part = (name: string, axis: ModelVec3): Part | null => {
      const node = model.getNode(name) as ModelNode | undefined;
      return node === undefined ? null : { node, axis: axisOf(axis), applied: 0 };
    };
    const present = <T>(items: (T | null)[]): T[] => items.filter((item): item is T => item !== null);
    return {
      props: present(manifest.props.map((prop) => part(prop.node, prop.axis))),
      gear: present(
        manifest.gear.map((leg) => {
          const base = part(leg.node, leg.retractAxis);
          return base === null ? null : { ...base, retractAngle: leg.retractAngleDeg * DEG };
        }),
      ),
      flaps: present(
        manifest.flaps.map((hinge) => {
          const base = part(hinge.node, hinge.axis);
          return base === null ? null : { ...base, hinge };
        }),
      ),
      fighter: bindFighter(manifest, part, (name) => (model.getNode(name) as ModelNode | undefined) ?? null),
    };
  }

  private pose(entry: RemoteModel, draw: RemoteAircraftDraw, dtReal: number): void {
    const model = entry.model;
    const parts = entry.parts;
    if (model === null || parts === null) {
      return;
    }
    const lat = draw.latDeg * DEG;
    const lon = draw.lonDeg * DEG;
    geodeticToEcef(lat, lon, draw.altM, this.pos);
    bodyToEcefQuat(lat, lon, draw.headingDeg * DEG, draw.pitchDeg * DEG, draw.rollDeg * DEG, this.quat);
    modelMatrixColumns(quatToMatrix(this.quat, this.rotation), this.pos, this.columns);
    Matrix4.unpack(this.columns, 0, model.modelMatrix);

    if (parts.props.length > 0) {
      const throttle = Math.min(Math.max(draw.throttle, 0), 1);
      const rpm = PROP_IDLE_RPM + (PROP_FULL_RPM - PROP_IDLE_RPM) * throttle;
      entry.propAngle = (entry.propAngle + propVisualStep(rpm, PROP_FULL_RPM, dtReal)) % (2 * Math.PI);
      for (const prop of parts.props) {
        this.rotate(prop, entry.propAngle);
      }
    }
    const gear = Math.min(Math.max(draw.gear, 0), 1);
    for (const leg of parts.gear) {
      this.rotate(leg, leg.retractAngle * (1 - gear));
    }
    const flapDeg = flapDegrees(AIRCRAFT[draw.aircraft], Math.min(Math.max(draw.flaps, 0), 1));
    for (const flap of parts.flaps) {
      this.rotate(flap, Math.min(Math.max(flapDeg, flap.hinge.minDeg), flap.hinge.maxDeg) * DEG);
    }
    const fighter = parts.fighter;
    if (fighter !== null) {
      // Only the flaps are known; the other surfaces stay neutral.
      this.fighterCommands.flapDeg = flapDeg;
      for (const surface of fighter.surfaces) {
        this.rotate(surface, surfaceAngleDeg(surface.surface, this.fighterCommands) * DEG);
      }
      const engine = remoteEngineState(draw.aircraft, draw.throttle);
      const flame = flameState(engine.afterburner, engine.afterburnerFraction, this.clock);
      for (const n of fighter.nozzles) {
        const petal = nozzlePetalDeg(n.nozzle, engine.nozzle) * DEG;
        for (const p of n.petals) {
          this.rotate(p, petal);
        }
        applyFlame(n, flame, this.scratchMatrix, this.scratchScale);
      }
    }
  }

  /** True while a remote player's afterburner flame is drawn (tests). */
  afterburnerShown(id: string): boolean {
    return this.models.get(id)?.parts?.fighter?.nozzles.some((n) => n.flame?.show === true) ?? false;
  }

  private rotate(part: Part, angle: number): void {
    if (Math.abs(angle - part.applied) < ANGLE_EPSILON) {
      return;
    }
    part.applied = angle;
    Quaternion.fromAxisAngle(part.axis, angle, this.scratchQuaternion);
    Matrix3.fromQuaternion(this.scratchQuaternion, this.scratchRotation);
    part.node.matrix = Matrix4.multiplyByMatrix3(part.node.originalMatrix, this.scratchRotation, this.scratchMatrix);
  }
}
