/**
 * Pre-flight camera: sits at a fixed point above the ground, looks at the horizon and turns
 * slowly through the compass. It exists so the world is visibly alive before any aircraft
 * exists; the aircraft camera systems replace it (unregister it, then register theirs).
 *
 * It is also the reference example of an EngineSubsystem: state advances in `fixedStep`, and
 * `frame` renders the pose interpolated between the last two steps with `alpha`.
 */
import { Cartesian3, Math as CesiumMath, type Camera } from 'cesium';
import type { EngineSubsystem } from '../Engine';

export interface IdleOrbitOptions {
  latDeg: number;
  lonDeg: number;
  /** Ellipsoidal height of the camera, metres. */
  heightM: number;
  /** Seconds for one full turn. Defaults to 240. */
  periodS?: number;
  /** Degrees below the horizon the camera looks. Defaults to 6. */
  lookDownDeg?: number;
}

export class IdleOrbitCamera implements EngineSubsystem {
  readonly name = 'idle-orbit-camera';

  private readonly destination: Cartesian3;
  private readonly orientation: { heading: number; pitch: number; roll: number };
  private readonly turnRate: number;
  private heading = 0;
  private previousHeading = 0;

  constructor(
    private readonly camera: Camera,
    options: IdleOrbitOptions,
  ) {
    this.destination = Cartesian3.fromDegrees(options.lonDeg, options.latDeg, options.heightM);
    this.orientation = { heading: 0, pitch: -CesiumMath.toRadians(options.lookDownDeg ?? 6), roll: 0 };
    this.turnRate = CesiumMath.TWO_PI / (options.periodS ?? 240);
  }

  fixedStep(dt: number): void {
    this.previousHeading = this.heading;
    this.heading += this.turnRate * dt;
    if (this.heading >= CesiumMath.TWO_PI) {
      this.heading -= CesiumMath.TWO_PI;
      this.previousHeading -= CesiumMath.TWO_PI;
    }
  }

  frame(_dtReal: number, alpha: number): void {
    this.orientation.heading = this.previousHeading + (this.heading - this.previousHeading) * alpha;
    this.camera.setView({ destination: this.destination, orientation: this.orientation });
  }
}
