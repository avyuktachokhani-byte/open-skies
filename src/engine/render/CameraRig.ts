/**
 * The game's cameras. One subsystem, two modes (the `view` in the flight store):
 *
 *  'external'  chase camera: behind and above the aircraft, following its heading with a short
 *              lag while staying level with the horizon. Drag on the canvas (mouse or one
 *              finger) to orbit, wheel / pinch to zoom (limits scale with the aircraft's size),
 *              double click / double tap to recentre. The camera is lifted whenever it would
 *              dip below the surface under it.
 *  'cockpit'   first person at the pilot's eye point (AircraftSpec.geometry.eye), fixed to the
 *              airframe. Drag to look around, wheel / pinch to zoom the field of view, double
 *              click / double tap to look ahead again.
 *
 * Cesium's own screenSpaceCameraController is disabled (viewer.ts); every frame this class
 * sets the camera from the interpolated aircraft pose. All pure geometry is in cameraMath.ts.
 */
import { Cartesian3, PerspectiveFrustum, type Camera } from 'cesium';
import { eulerFromBodyToEcefQuat, quatRotate, type EulerAngles } from '@/lib/geo/attitude';
import { ecefToGeodetic, type Geodetic } from '@/lib/geo/ecef';
import { ellipsoidNormal, nedVectorToEcef } from '@/lib/geo/frames';
import type { Quat, Vec3 } from '@/sim/types';
import type { ViewMode } from '@/state/flightStore';
import type { EngineSubsystem } from '../Engine';
import type { FlightSystem } from '../flight/FlightSystem';
import type { GroundProbe } from '../world/ground';
import {
  CHASE_VERTICAL_FOV,
  COCKPIT_VERTICAL_FOV,
  LOOK_MAX_PITCH,
  LOOK_MIN_PITCH,
  MAX_VERTICAL_FOV,
  MIN_COCKPIT_VERTICAL_FOV,
  ORBIT_DEFAULT_PITCH,
  TAP_MAX_MOVE_PX,
  TAP_MAX_MS,
  applyLookDrag,
  applyOrbitDrag,
  applyZoom,
  approachAngle,
  cesiumFov,
  chaseAimHeightM,
  chaseDistanceLimits,
  chaseGroundClearanceM,
  chaseOffsetNed,
  clamp,
  heightAboveSurface,
  isDoubleTap,
  lookBasisBody,
  smoothingFactor,
  verticalFovFor,
  wheelZoomFactor,
  type DistanceLimits,
  type LookState,
  type OrbitState,
  type Tap,
} from './cameraMath';

/** Time constant with which the chase camera swings round to the aircraft's heading, seconds. */
const HEADING_FOLLOW_TAU_S = 0.55;
/** Time constant of zoom and recentre animations, seconds. */
const EASE_TAU_S = 0.12;

interface ActivePointer {
  x: number;
  y: number;
  startX: number;
  startY: number;
  startMs: number;
  moved: number;
}

export class CameraRig implements EngineSubsystem {
  readonly name = 'cameras';

  /** Camera position of the last frame, ECEF metres. */
  readonly position: Vec3 = [0, 0, 0];
  /** Pilot eye point of the last frame, ECEF metres. */
  readonly eye: Vec3 = [0, 0, 0];

  private viewMode: ViewMode = 'external';
  private limits: DistanceLimits = chaseDistanceLimits(6);
  private readonly orbit: OrbitState = { yaw: 0, pitch: ORBIT_DEFAULT_PITCH, distanceM: this.limits.defaultM };
  private targetDistanceM = this.limits.defaultM;
  private readonly look: LookState = { yaw: 0, pitch: 0 };
  private cockpitFov = COCKPIT_VERTICAL_FOV;
  /** Neutral head pitch in the cockpit view (set by the cockpit overlay per aircraft type). */
  private cockpitRestPitch = 0;
  private followHeading: number | null = null;
  /** While true the orbit / look angles ease back to their defaults. */
  private recentring = false;

  private readonly pointers = new Map<number, ActivePointer>();
  private pinchDistance = 0;
  private lastTap: Tap | null = null;

  private readonly pos: Vec3 = [0, 0, 0];
  private readonly quat: Quat = [0, 0, 0, 1];
  private readonly geodetic: Geodetic = { lat: 0, lon: 0, height: 0 };
  private readonly cameraGeodetic: Geodetic = { lat: 0, lon: 0, height: 0 };
  private readonly euler: EulerAngles = { heading: 0, pitch: 0, roll: 0 };
  private readonly up: Vec3 = [0, 0, 0];
  private readonly offset: Vec3 = [0, 0, 0];
  private readonly a: Vec3 = [0, 0, 0];
  private readonly b: Vec3 = [0, 0, 0];
  private readonly destination = new Cartesian3();
  private readonly direction = new Cartesian3();
  private readonly cameraUp = new Cartesian3();
  private readonly right = new Cartesian3();
  private readonly orientation = { direction: this.direction, up: this.cameraUp };

  constructor(
    private readonly camera: Camera,
    private readonly canvas: HTMLCanvasElement,
    private readonly flight: FlightSystem,
    private readonly ground: GroundProbe,
  ) {}

  get mode(): ViewMode {
    return this.viewMode;
  }

  /** The chase camera's place around the aircraft (read only). */
  get orbitState(): Readonly<OrbitState> {
    return this.orbit;
  }

  /** The first-person head direction (read only). */
  get lookState(): Readonly<LookState> {
    return this.look;
  }

  /** Switches the view at once (no transition). */
  setMode(mode: ViewMode): void {
    this.viewMode = mode;
    this.pointers.clear();
    this.recentring = false;
  }

  /** Tells the chase camera how big the aircraft is; zoom limits and the default distance follow. */
  setAircraftRadius(boundingRadiusM: number): void {
    const previous = this.limits;
    this.limits = chaseDistanceLimits(boundingRadiusM);
    // Keep the same relative zoom for the new aircraft.
    const relative = this.targetDistanceM / previous.defaultM;
    this.targetDistanceM = clamp(relative * this.limits.defaultM, this.limits.minM, this.limits.maxM);
    this.orbit.distanceM = this.targetDistanceM;
  }

  /**
   * Sets the neutral head pitch of the cockpit view (radians, negative looks down): the angle at
   * which a type's panel and the view ahead both fit on screen. The present head direction keeps
   * its offset from the neutral one; recentring returns to it.
   */
  setCockpitRestPitch(pitch: number): void {
    const safe = Number.isFinite(pitch) ? clamp(pitch, LOOK_MIN_PITCH, LOOK_MAX_PITCH) : 0;
    this.look.pitch = clamp(this.look.pitch + safe - this.cockpitRestPitch, LOOK_MIN_PITCH, LOOK_MAX_PITCH);
    this.cockpitRestPitch = safe;
  }

  /** Drops the heading lag (after a spawn or teleport the camera must not swing across the sky). */
  snap(): void {
    this.followHeading = null;
  }

  /** Eases the view back to its default: behind the aircraft / looking straight ahead. */
  recentre(): void {
    this.recentring = true;
    if (this.viewMode === 'external') {
      this.targetDistanceM = this.limits.defaultM;
    } else {
      this.cockpitFov = COCKPIT_VERTICAL_FOV;
    }
  }

  /** Listens for drag, pinch, wheel and double tap on the canvas. @returns the function that stops listening. */
  attach(): () => void {
    const canvas = this.canvas;
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }
      this.pointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
        startX: event.clientX,
        startY: event.clientY,
        startMs: event.timeStamp,
        moved: 0,
      });
      this.pinchDistance = this.pointerSpread();
      this.recentring = false;
      canvas.setPointerCapture?.(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      const pointer = this.pointers.get(event.pointerId);
      if (pointer === undefined) {
        return;
      }
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.moved += Math.hypot(dx, dy);
      if (this.pointers.size === 1) {
        this.drag(dx, dy);
      } else if (this.pointers.size === 2) {
        const spread = this.pointerSpread();
        if (this.pinchDistance > 0 && spread > 0) {
          this.zoom(this.pinchDistance / spread);
        }
        this.pinchDistance = spread;
      }
    };
    const onPointerEnd = (event: PointerEvent) => {
      const pointer = this.pointers.get(event.pointerId);
      if (pointer === undefined) {
        return;
      }
      this.pointers.delete(event.pointerId);
      this.pinchDistance = this.pointerSpread();
      if (event.type !== 'pointerup' || this.pointers.size > 0) {
        return;
      }
      if (pointer.moved <= TAP_MAX_MOVE_PX && event.timeStamp - pointer.startMs <= TAP_MAX_MS) {
        const tap: Tap = { timeMs: event.timeStamp, x: event.clientX, y: event.clientY };
        if (isDoubleTap(this.lastTap, tap)) {
          this.lastTap = null;
          this.recentre();
        } else {
          this.lastTap = tap;
        }
      }
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      // deltaMode 1 = lines, 2 = pages: bring them to roughly pixel scale.
      const scale = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 600 : 1;
      this.zoom(wheelZoomFactor(event.deltaY * scale));
    };
    const onContextMenu = (event: Event) => event.preventDefault();

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerEnd);
    canvas.addEventListener('pointercancel', onPointerEnd);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerEnd);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
      this.pointers.clear();
    };
  }

  frame(dtReal: number, alpha: number): void {
    this.flight.renderPose(alpha, this.pos, this.quat);
    ecefToGeodetic(this.pos[0], this.pos[1], this.pos[2], this.geodetic);
    const { lat, lon } = this.geodetic;
    ellipsoidNormal(lat, lon, this.up);

    // The eye point is tracked in both modes (the view switch and tests read it).
    quatRotate(this.quat, this.flight.spec.geometry.eye, this.a);
    this.eye[0] = this.pos[0] + this.a[0];
    this.eye[1] = this.pos[1] + this.a[1];
    this.eye[2] = this.pos[2] + this.a[2];

    const ease = smoothingFactor(dtReal, EASE_TAU_S);
    const aspect = this.canvas.clientHeight > 0 ? this.canvas.clientWidth / this.canvas.clientHeight : 1;
    let verticalFov: number;
    if (this.viewMode === 'external') {
      this.frameChase(dtReal, ease);
      verticalFov = verticalFovFor(CHASE_VERTICAL_FOV, aspect);
    } else {
      this.frameCockpit(ease);
      verticalFov = verticalFovFor(this.cockpitFov, aspect);
    }

    const frustum = this.camera.frustum;
    if (frustum instanceof PerspectiveFrustum) {
      frustum.fov = cesiumFov(verticalFov, aspect);
    }
    this.camera.setView({ destination: this.destination, orientation: this.orientation });
  }

  dispose(): void {
    this.pointers.clear();
  }

  // ---------------------------------------------------------------------------------------

  private frameChase(dtReal: number, ease: number): void {
    const orbit = this.orbit;
    if (this.recentring) {
      orbit.yaw = approachAngle(orbit.yaw, 0, ease);
      orbit.pitch += (ORBIT_DEFAULT_PITCH - orbit.pitch) * ease;
      if (Math.abs(orbit.yaw) < 1e-3 && Math.abs(orbit.pitch - ORBIT_DEFAULT_PITCH) < 1e-3) {
        this.recentring = false;
      }
    }
    orbit.distanceM += (this.targetDistanceM - orbit.distanceM) * ease;

    eulerFromBodyToEcefQuat(this.quat, this.geodetic.lat, this.geodetic.lon, this.euler);
    this.followHeading =
      this.followHeading === null
        ? this.euler.heading
        : approachAngle(this.followHeading, this.euler.heading, smoothingFactor(dtReal, HEADING_FOLLOW_TAU_S));

    // Aim a little above the aircraft; the camera sits on the orbit around that point.
    const aimHeight = chaseAimHeightM(orbit.distanceM);
    const aim = this.a;
    aim[0] = this.pos[0] + this.up[0] * aimHeight;
    aim[1] = this.pos[1] + this.up[1] * aimHeight;
    aim[2] = this.pos[2] + this.up[2] * aimHeight;
    chaseOffsetNed(this.followHeading, orbit, this.offset);
    nedVectorToEcef(this.offset, this.geodetic.lat, this.geodetic.lon, this.b);
    let x = aim[0] + this.b[0];
    let y = aim[1] + this.b[1];
    let z = aim[2] + this.b[2];

    // Never below the ground (or a roof): lift the camera straight up when it would be.
    ecefToGeodetic(x, y, z, this.cameraGeodetic);
    const cameraHeight = this.cameraGeodetic.height;
    const surface = this.ground.sampleHeight(this.cameraGeodetic.lat, this.cameraGeodetic.lon, cameraHeight + 2);
    const lift = heightAboveSurface(cameraHeight, surface, chaseGroundClearanceM(orbit.distanceM)) - cameraHeight;
    if (lift > 0) {
      x += this.up[0] * lift;
      y += this.up[1] * lift;
      z += this.up[2] * lift;
    }

    this.setCamera(x, y, z, aim[0] - x, aim[1] - y, aim[2] - z, this.up);
  }

  private frameCockpit(ease: number): void {
    if (this.recentring) {
      this.look.yaw += (0 - this.look.yaw) * ease;
      this.look.pitch += (this.cockpitRestPitch - this.look.pitch) * ease;
      if (Math.abs(this.look.yaw) < 1e-3 && Math.abs(this.look.pitch - this.cockpitRestPitch) < 1e-3) {
        this.recentring = false;
      }
    }
    lookBasisBody(this.look, this.a, this.b);
    quatRotate(this.quat, this.a, this.a);
    quatRotate(this.quat, this.b, this.b);
    this.setCamera(this.eye[0], this.eye[1], this.eye[2], this.a[0], this.a[1], this.a[2], this.b);
  }

  /** Stores the camera pose; `up` only needs to be roughly up and is made perpendicular here. */
  private setCamera(x: number, y: number, z: number, dx: number, dy: number, dz: number, up: Vec3): void {
    this.position[0] = x;
    this.position[1] = y;
    this.position[2] = z;
    Cartesian3.fromElements(x, y, z, this.destination);
    Cartesian3.normalize(Cartesian3.fromElements(dx, dy, dz, this.direction), this.direction);
    Cartesian3.fromElements(up[0], up[1], up[2], this.cameraUp);
    Cartesian3.cross(this.direction, this.cameraUp, this.right);
    if (Cartesian3.magnitudeSquared(this.right) < 1e-8) {
      // Looking straight along "up" (camera directly above the aircraft): use the follow heading as up.
      const heading = this.followHeading ?? 0;
      this.offset[0] = Math.cos(heading);
      this.offset[1] = Math.sin(heading);
      this.offset[2] = 0;
      nedVectorToEcef(this.offset, this.geodetic.lat, this.geodetic.lon, this.b);
      Cartesian3.fromElements(this.b[0], this.b[1], this.b[2], this.cameraUp);
      Cartesian3.cross(this.direction, this.cameraUp, this.right);
    }
    Cartesian3.normalize(this.right, this.right);
    Cartesian3.normalize(Cartesian3.cross(this.right, this.direction, this.cameraUp), this.cameraUp);
  }

  private drag(dxPx: number, dyPx: number): void {
    const viewport = Math.min(this.canvas.clientWidth, this.canvas.clientHeight);
    if (this.viewMode === 'external') {
      applyOrbitDrag(this.orbit, dxPx, dyPx, viewport);
    } else {
      applyLookDrag(this.look, dxPx, dyPx, viewport);
    }
  }

  /** @param factor below 1 zooms in. */
  private zoom(factor: number): void {
    if (this.viewMode === 'external') {
      this.targetDistanceM = applyZoom(this.targetDistanceM, factor, this.limits);
    } else {
      this.cockpitFov = clamp(this.cockpitFov * factor, MIN_COCKPIT_VERTICAL_FOV, MAX_VERTICAL_FOV);
    }
  }

  /** Distance between the two touch points, or 0 unless exactly two are down. */
  private pointerSpread(): number {
    if (this.pointers.size !== 2) {
      return 0;
    }
    const [first, second] = [...this.pointers.values()];
    return Math.hypot(first.x - second.x, first.y - second.y);
  }
}
