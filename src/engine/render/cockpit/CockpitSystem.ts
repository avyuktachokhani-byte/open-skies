/**
 * The cockpit view's interior (brief, Architecture 4): a three.js scene on a transparent canvas
 * layered over Cesium's canvas inside the engine container. Pointer events pass through to the
 * Cesium canvas, where the camera rig handles drag-to-look.
 *
 * - Lazy: the renderer, canvas and the type's cockpit are created the first time the cockpit
 *   view is shown; cockpits already built are kept for instant type swaps; everything is
 *   released by `dispose()` (with the engine).
 * - Camera: rendered from Cesium's `postRender` event, so every frame uses exactly the field of
 *   view and aspect Cesium just drew with, and the eye point + head direction the camera rig used
 *   (cockpit frame: frames.ts). The cockpit is rigid with the airframe, so the world seen through
 *   the open windows lines up with it.
 * - Instruments: painted to canvas textures from the live telemetry, each surface at its own rate
 *   (20-30 Hz for flight instruments) and only when what it shows changed.
 * - Moving parts follow engine.controls; levers ease between detents.
 * - Pixel ratio and antialiasing follow the graphics quality; lighting follows the sun.
 */
import { JulianDate, PerspectiveFrustum } from 'cesium';
import {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { quatRotate, quatRotateInverse } from '@/lib/geo/attitude';
import { ellipsoidNormal } from '@/lib/geo/frames';
import type { AircraftId, Quat, Vec3 } from '@/sim/types';
import type { EngineSubsystem } from '../../Engine';
import type { FlightSystem } from '../../flight/FlightSystem';
import type { ControlState } from '../../input/controls';
import type { QualitySettings } from '../../world/quality';
import type { WorldViewer } from '../../world/viewer';
import type { CameraRig } from '../CameraRig';
import { smoothingFactor } from '../cameraMath';
import { buildCockpit, type BuiltCockpit } from './build/buildCockpit';
import { bodyVectorToCockpit, cockpitEyePoint, cockpitLighting, cockpitLookBasis, type CockpitLighting } from './frames';
import { paintFace } from './instruments/draw';
import { PAINTERS } from './instruments/painters';
import { createReadings, readingsKey, updateReadings, type InstrumentReadings } from './instruments/readings';
import { COCKPIT_LAYOUTS } from './layouts';
import type { ControlPositions, InstrumentRole } from './layouts/types';
import { sunDirectionEcef, sunElevation } from './sun';

/** Nearest and farthest distances the cockpit scene draws, metres (the far end covers the wingtips). */
export const COCKPIT_NEAR_M = 0.02;
const COCKPIT_FAR_M = 120;
/** Time constant with which levers and controls ease to their new positions, seconds. */
const PART_EASE_TAU_S = 0.06;
/** How often the sun's direction is recomputed from the world clock, seconds. */
const SUN_UPDATE_S = 1;

/** The quality manager's part this system uses (World.quality). */
export interface CockpitQualitySource {
  readonly settings: QualitySettings;
  onChange(listener: (settings: QualitySettings) => void): () => void;
}

export interface CockpitDependencies {
  viewer: WorldViewer;
  flight: FlightSystem;
  cameras: CameraRig;
  controls: ControlState;
  quality: CockpitQualitySource;
}

/** What the e2e hook reports about the cockpit (window.__openSkies.cockpit). */
export interface CockpitState {
  /** The renderer and canvas exist (they are made the first time the cockpit is shown). */
  created: boolean;
  /** The overlay canvas is displayed. */
  shown: boolean;
  /** Type of the cockpit on display, or null. */
  aircraft: AircraftId | null;
  instrumentFit: string | null;
  /** The readings the instruments last painted. */
  readings: InstrumentReadings | null;
  /** Total instrument surface repaints so far. */
  paints: number;
  /** Instrument faces of the cockpit on display and what they show. */
  faces: { id: string; surface: string; roles: InstrumentRole[] }[];
  /** Moving parts and their present motion amounts (radians or metres). */
  parts: Record<string, number[]>;
  /** Draw calls and triangles of the last cockpit frame. */
  drawCalls: number;
  triangles: number;
  pixelRatio: number;
  antialias: boolean;
  /** Frustum of the last cockpit frame and of Cesium's camera at that moment. */
  camera: { fovyDeg: number; aspect: number; near: number; cesiumFovyDeg: number; cesiumAspect: number } | null;
  /** Lighting in effect (sun elevation and the derived levels). */
  lighting: (CockpitLighting & { sunElevationDeg: number }) | null;
  /** Set when the overlay could not be created (the first-person view then runs without it). */
  error: string | null;
}

/** How well the cockpit camera matches Cesium's camera, for tests. */
export interface CockpitAlignment {
  directionErrorDeg: number;
  upErrorDeg: number;
  positionErrorM: number;
  fovyErrorDeg: number;
  aspectError: number;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sameRect(a: readonly number[], b: readonly number[]): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

export class CockpitSystem implements EngineSubsystem {
  readonly name = 'cockpit';

  private active = false;
  private disposed = false;
  private error: string | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private renderer: WebGLRenderer | null = null;
  private antialias = false;
  private pixelRatio = 1;
  private scene: Scene | null = null;
  private camera: PerspectiveCamera | null = null;
  private hemisphere: HemisphereLight | null = null;
  private sunLight: DirectionalLight | null = null;
  private flood: AmbientLight | null = null;
  private readonly built = new Map<AircraftId, BuiltCockpit>();
  private current: BuiltCockpit | null = null;
  private readings: InstrumentReadings | null = null;
  private paintedReadings: InstrumentReadings | null = null;
  private paints = 0;
  private renderPending = false;
  /** True until the parts have been placed once for the cockpit on display (no easing then). */
  private snapParts = true;
  private removeListeners: (() => void)[] = [];
  private lastRender: CockpitState['camera'] = null;
  private lighting: CockpitState['lighting'] = null;

  private readonly pos: Vec3 = [0, 0, 0];
  private readonly quat: Quat = [0, 0, 0, 1];
  private readonly sunEcef: Vec3 = [0, 0, 1];
  private sunAgeS = Infinity;
  private readonly up: Vec3 = [0, 0, 0];
  private readonly scratch: Vec3 = [0, 0, 0];
  private readonly scratch2: Vec3 = [0, 0, 0];
  private readonly eye: Vec3 = [0, 0, 0];
  private readonly forward: Vec3 = [0, 0, 0];
  private readonly headUp: Vec3 = [0, 0, 0];
  private readonly target = new Vector3();
  private readonly axis = new Vector3();
  private readonly controlPositions: ControlPositions = {
    pitch: 0,
    roll: 0,
    yaw: 0,
    throttle: 0,
    flapIndex: 0,
    gearDown: true,
    speedbrake: 0,
    brake: 0,
  };

  constructor(private readonly deps: CockpitDependencies) {
    this.applyRestPitch(deps.flight.aircraftId);
  }

  /** Shows (true) or hides (false) the cockpit. Hiding takes effect at once; showing on the next frame. */
  setActive(active: boolean): void {
    this.active = active;
    if (!active && this.canvas !== null) {
      this.canvas.style.display = 'none';
    }
    this.snapParts = true;
  }

  /** The aircraft type changed: the head's neutral pitch follows the new cockpit at once. */
  setAircraft(id: AircraftId): void {
    this.applyRestPitch(id);
  }

  get state(): CockpitState {
    const current = this.current;
    const parts: Record<string, number[]> = {};
    for (const part of current?.parts ?? []) {
      parts[part.spec.id] = [...part.amounts];
    }
    const info = this.renderer?.info.render;
    return {
      created: this.renderer !== null,
      shown: this.canvas !== null && this.canvas.style.display !== 'none',
      aircraft: current?.layout.aircraft ?? null,
      instrumentFit: current?.layout.instrumentFit ?? null,
      readings: this.paintedReadings === null ? null : structuredClone(this.paintedReadings),
      paints: this.paints,
      faces:
        current?.surfaces.flatMap((surface) =>
          surface.spec.faces.map((f) => ({ id: f.id, surface: surface.spec.id, roles: [...f.roles] })),
        ) ?? [],
      parts,
      drawCalls: info?.calls ?? 0,
      triangles: info?.triangles ?? 0,
      pixelRatio: this.pixelRatio,
      antialias: this.antialias,
      camera: this.lastRender === null ? null : { ...this.lastRender },
      lighting: this.lighting === null ? null : { ...this.lighting },
      error: this.error,
    };
  }

  /** Compares the cockpit camera of the last frame with Cesium's camera (null before the first cockpit frame). */
  alignment(): CockpitAlignment | null {
    const camera = this.camera;
    if (camera === null || this.lastRender === null) {
      return null;
    }
    const cesium = this.deps.viewer.camera;
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    // Columns of the camera matrix: x = right, y = up, -z = view direction (cockpit frame).
    const toEcef = (cx: number, cy: number, cz: number, out: Vec3): Vec3 => {
      // Inverse of bodyVectorToCockpit: body = (-z, x, -y).
      this.scratch2[0] = -cz;
      this.scratch2[1] = cx;
      this.scratch2[2] = -cy;
      return quatRotate(this.quat, this.scratch2, out);
    };
    const angle = (a: Vec3, b: { x: number; y: number; z: number }) => {
      const dot = (a[0] * b.x + a[1] * b.y + a[2] * b.z) / (Math.hypot(a[0], a[1], a[2]) * Math.hypot(b.x, b.y, b.z));
      return (Math.acos(Math.min(Math.max(dot, -1), 1)) * 180) / Math.PI;
    };
    const direction = toEcef(-e[8], -e[9], -e[10], [0, 0, 0]);
    const up = toEcef(e[4], e[5], e[6], [0, 0, 0]);
    // Camera position: body = (eye.x - z, x, eye.z - y).
    const eye = this.deps.flight.spec.geometry.eye;
    const body: Vec3 = [eye[0] - camera.position.z, camera.position.x, eye[2] - camera.position.y];
    const offset = quatRotate(this.quat, body, [0, 0, 0]);
    const p = cesium.positionWC;
    const frustum = cesium.frustum;
    const cesiumFovy = frustum instanceof PerspectiveFrustum ? ((frustum.fovy ?? NaN) * 180) / Math.PI : NaN;
    const cesiumAspect = frustum instanceof PerspectiveFrustum ? (frustum.aspectRatio ?? NaN) : NaN;
    return {
      directionErrorDeg: angle(direction, cesium.directionWC),
      upErrorDeg: angle(up, cesium.upWC),
      positionErrorM: Math.hypot(this.pos[0] + offset[0] - p.x, this.pos[1] + offset[1] - p.y, this.pos[2] + offset[2] - p.z),
      fovyErrorDeg: Math.abs(camera.fov - cesiumFovy),
      aspectError: Math.abs(camera.aspect - cesiumAspect),
    };
  }

  frame(dtReal: number, alpha: number): void {
    if (!this.active || this.disposed || this.error !== null) {
      return;
    }
    if (!this.ensureRenderer()) {
      return;
    }
    const cockpit = this.ensureCockpit(this.deps.flight.aircraftId);
    if (cockpit === null) {
      return;
    }
    this.deps.flight.renderPose(alpha, this.pos, this.quat);
    this.updateParts(cockpit, dtReal);
    this.updateInstruments(cockpit, dtReal);
    this.updateLighting(cockpit, dtReal);
    this.renderPending = true;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const remove of this.removeListeners.splice(0)) {
      remove();
    }
    for (const cockpit of this.built.values()) {
      cockpit.dispose();
    }
    this.built.clear();
    this.current = null;
    this.releaseRenderer();
    this.scene = null;
    this.camera = null;
  }

  // ---------------------------------------------------------------------------------------------

  private applyRestPitch(id: AircraftId): void {
    this.deps.cameras.setCockpitRestPitch(COCKPIT_LAYOUTS[id].restLookPitch);
  }

  /** Creates the scene, the renderer and its canvas on first use. @returns false if that failed. */
  private ensureRenderer(): boolean {
    if (this.renderer !== null) {
      return true;
    }
    try {
      if (this.scene === null) {
        this.createScene();
        const quality = this.deps.quality;
        this.removeListeners.push(
          quality.onChange((settings) => this.applyQuality(settings)),
          this.deps.viewer.scene.postRender.addEventListener(() => this.render()),
        );
      }
      this.createRenderer(this.deps.quality.settings);
      return true;
    } catch (error) {
      this.error = `The cockpit could not be drawn: ${describe(error)}`;
      console.warn(this.error);
      this.releaseRenderer();
      return false;
    }
  }

  private createScene(): void {
    const scene = new Scene();
    this.scene = scene;
    this.camera = new PerspectiveCamera(58, 1, COCKPIT_NEAR_M, COCKPIT_FAR_M);
    // In the scene so that what rides on it (a helmet display) is drawn.
    scene.add(this.camera);
    this.hemisphere = new HemisphereLight(0xdfe8f5, 0x4a4238, 1);
    this.sunLight = new DirectionalLight(0xfff4e0, 1);
    this.flood = new AmbientLight(0xffd9a0, 0);
    scene.add(this.hemisphere, this.sunLight, this.sunLight.target, this.flood);
  }

  private createRenderer(settings: QualitySettings): void {
    const canvas = document.createElement('canvas');
    canvas.dataset.testid = 'cockpit-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;display:none;pointer-events:none;touch-action:none;';
    this.antialias = settings.antiAliasing !== 'none';
    const renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: this.antialias,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    this.canvas = canvas;
    this.renderer = renderer;
    this.applyPixelRatio(settings);
    this.deps.viewer.container.appendChild(canvas);
  }

  private releaseRenderer(): void {
    if (this.renderer !== null) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer = null;
    }
    this.canvas?.remove();
    this.canvas = null;
  }

  private applyQuality(settings: QualitySettings): void {
    if (this.renderer === null) {
      return;
    }
    if ((settings.antiAliasing !== 'none') !== this.antialias) {
      // Antialiasing is fixed when a WebGL context is made: start a new one.
      const shown = this.canvas?.style.display !== 'none';
      this.releaseRenderer();
      try {
        this.createRenderer(settings);
      } catch (error) {
        this.error = `The cockpit could not be drawn: ${describe(error)}`;
        console.warn(this.error);
        this.releaseRenderer();
        return;
      }
      if (shown) {
        this.renderPending = true;
      }
      return;
    }
    this.applyPixelRatio(settings);
  }

  private applyPixelRatio(settings: QualitySettings): void {
    const device = window.devicePixelRatio || 1;
    this.pixelRatio = Math.min(device, settings.maxPixelRatio) * settings.resolutionScale;
    this.renderer?.setPixelRatio(this.pixelRatio);
  }

  private ensureCockpit(id: AircraftId): BuiltCockpit | null {
    if (this.current?.layout.aircraft === id) {
      return this.current;
    }
    const layout = COCKPIT_LAYOUTS[id];
    if (this.scene === null) {
      return null;
    }
    let cockpit = this.built.get(id);
    if (cockpit === undefined) {
      cockpit = buildCockpit(layout, (w, h) => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        return canvas;
      });
      this.built.set(id, cockpit);
    }
    if (this.current !== null) {
      this.scene.remove(this.current.root);
      this.current.hmd?.removeFromParent();
    }
    this.scene.add(cockpit.root);
    if (cockpit.hmd !== null && this.camera !== null) {
      // The helmet display turns with the head: it rides on the camera.
      this.camera.add(cockpit.hmd);
    }
    this.current = cockpit;
    this.readings = createReadings(this.deps.flight.spec);
    for (const surface of cockpit.surfaces) {
      surface.lastKey = '';
      surface.dueInS = 0;
    }
    this.snapParts = true;
    return cockpit;
  }

  private updateParts(cockpit: BuiltCockpit, dtReal: number): void {
    const controls = this.deps.controls;
    const c = this.controlPositions;
    c.pitch = controls.pitch;
    c.roll = controls.roll;
    c.yaw = controls.yaw;
    c.throttle = controls.throttle;
    c.flapIndex = controls.flapIndex;
    c.gearDown = controls.gearDown;
    c.speedbrake = controls.spoiler;
    c.brake = controls.brake;
    const ease = this.snapParts ? 1 : smoothingFactor(dtReal, PART_EASE_TAU_S);
    this.snapParts = false;
    for (const part of cockpit.parts) {
      const motions = part.spec.motions;
      for (let i = 0; i < motions.length; i += 1) {
        const motion = motions[i];
        const target = motion.amount(c);
        const amount = part.amounts[i] + (target - part.amounts[i]) * ease;
        part.amounts[i] = amount;
        const joint = part.joints[i];
        this.axis.set(motion.axis[0], motion.axis[1], motion.axis[2]);
        if (motion.type === 'rotate') {
          joint.quaternion.setFromAxisAngle(this.axis, amount);
        } else {
          joint.position.copy(this.axis).multiplyScalar(amount);
        }
      }
    }
  }

  private updateInstruments(cockpit: BuiltCockpit, dtReal: number): void {
    const readings = this.readings;
    if (readings === null) {
      return;
    }
    let due = false;
    for (const surface of cockpit.surfaces) {
      surface.dueInS -= dtReal;
      if (surface.dueInS <= 0 || surface.lastKey === '') {
        due = true;
      }
    }
    if (!due) {
      return;
    }
    const flight = this.deps.flight;
    const date = JulianDate.toDate(this.deps.viewer.clock.currentTime);
    const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
    // Only a helmet display depends on where the head points (and repaints as it turns).
    const look = cockpit.hmd === null ? undefined : this.deps.cameras.lookState;
    updateReadings(
      flight.spec,
      flight.telemetry,
      {
        omega: flight.state.omega,
        massKg: flight.state.massKg,
        utcHours,
        look: look === undefined ? undefined : { yawDeg: (look.yaw * 180) / Math.PI, pitchDeg: (look.pitch * 180) / Math.PI },
      },
      readings,
    );
    const key = readingsKey(readings);
    for (const surface of cockpit.surfaces) {
      if (surface.dueInS > 0 && surface.lastKey !== '') {
        continue;
      }
      // Next refresh one period from now; never let a backlog build up.
      surface.dueInS = Math.max(surface.dueInS + 1 / surface.spec.hz, 0.5 / surface.spec.hz);
      if (key === surface.lastKey) {
        continue;
      }
      const painters = PAINTERS[surface.spec.painter];
      const faces = surface.spec.faces;
      for (let i = 0; i < faces.length; i += 1) {
        const face = faces[i];
        const painter = painters[face.id];
        // Faces that share a canvas rectangle (the first officer's repeat of a display) show one picture: paint it once.
        if (painter !== undefined && !faces.slice(0, i).some((other) => sameRect(other.rect, face.rect))) {
          paintFace(surface.context, painter, face.rect, readings, flight.spec);
        }
      }
      surface.texture.needsUpdate = true;
      surface.lastKey = key;
      surface.paints += 1;
      this.paints += 1;
    }
    this.paintedReadings = readings;
  }

  private updateLighting(cockpit: BuiltCockpit, dtReal: number): void {
    const hemisphere = this.hemisphere;
    const sunLight = this.sunLight;
    const flood = this.flood;
    if (hemisphere === null || sunLight === null || flood === null) {
      return;
    }
    this.sunAgeS += dtReal;
    if (this.sunAgeS >= SUN_UPDATE_S) {
      this.sunAgeS = 0;
      sunDirectionEcef(JulianDate.toDate(this.deps.viewer.clock.currentTime).getTime(), this.sunEcef);
    }
    const telemetry = this.deps.flight.telemetry;
    ellipsoidNormal((telemetry.latDeg * Math.PI) / 180, (telemetry.lonDeg * Math.PI) / 180, this.up);
    const elevation = sunElevation(this.sunEcef, this.up);
    const light = cockpitLighting(elevation);
    this.lighting = { ...light, sunElevationDeg: (elevation * 180) / Math.PI };

    // Sky light from the world's up, sunlight from the sun, both turned into the cockpit frame.
    bodyVectorToCockpit(quatRotateInverse(this.quat, this.up, this.scratch), this.scratch);
    hemisphere.position.set(this.scratch[0], this.scratch[1], this.scratch[2]);
    hemisphere.intensity = 2.2 * light.ambient;
    bodyVectorToCockpit(quatRotateInverse(this.quat, this.sunEcef, this.scratch), this.scratch);
    sunLight.position.set(this.scratch[0] * 10, this.scratch[1] * 10, this.scratch[2] * 10);
    sunLight.intensity = 1.6 * light.sun;
    flood.intensity = 0.35 * light.panelLights;
    for (const surface of cockpit.surfaces) {
      const material = surface.material;
      if (surface.selfLit) {
        material.color.setScalar(light.displays);
      } else if ('emissiveIntensity' in material) {
        material.emissiveIntensity = 0.5 * light.panelLights;
      }
    }
    if (cockpit.labelMaterial !== null) {
      cockpit.labelMaterial.emissiveIntensity = 0.6 * light.panelLights;
    }
  }

  /** Draws the cockpit right after Cesium has drawn the world, with Cesium's frustum. */
  private render(): void {
    const renderer = this.renderer;
    const scene = this.scene;
    const camera = this.camera;
    const canvas = this.canvas;
    if (!this.active || !this.renderPending || renderer === null || scene === null || camera === null || canvas === null) {
      return;
    }
    this.renderPending = false;
    const frustum = this.deps.viewer.camera.frustum;
    if (!(frustum instanceof PerspectiveFrustum)) {
      return;
    }
    const fovy = frustum.fovy;
    const aspect = frustum.aspectRatio;
    if (fovy === undefined || aspect === undefined || !(fovy > 0) || !(aspect > 0)) {
      return;
    }
    const cesiumCanvas = this.deps.viewer.canvas;
    const width = cesiumCanvas.clientWidth;
    const height = cesiumCanvas.clientHeight;
    if (width === 0 || height === 0) {
      return;
    }
    // Same drawing-buffer rule as WebGLRenderer.setSize: floor(css size * pixel ratio).
    if (canvas.width !== Math.floor(width * this.pixelRatio) || canvas.height !== Math.floor(height * this.pixelRatio)) {
      renderer.setSize(width, height, false);
    }

    // Field of view and aspect exactly as Cesium just used them.
    camera.fov = (fovy * 180) / Math.PI;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    // Eye point and head direction in the cockpit frame (the same look state the rig used).
    const spec = this.deps.flight.spec;
    cockpitEyePoint(spec.geometry.eye, this.eye);
    cockpitLookBasis(this.deps.cameras.lookState, this.forward, this.headUp);
    camera.position.set(this.eye[0], this.eye[1], this.eye[2]);
    camera.up.set(this.headUp[0], this.headUp[1], this.headUp[2]);
    this.target.set(this.eye[0] + this.forward[0], this.eye[1] + this.forward[1], this.eye[2] + this.forward[2]);
    camera.lookAt(this.target);

    renderer.render(scene, camera);
    this.lastRender = {
      fovyDeg: camera.fov,
      aspect: camera.aspect,
      near: camera.near,
      cesiumFovyDeg: (fovy * 180) / Math.PI,
      cesiumAspect: aspect,
    };
    if (canvas.style.display === 'none') {
      canvas.style.display = 'block';
    }
  }
}

