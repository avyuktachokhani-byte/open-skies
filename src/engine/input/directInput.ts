/**
 * Several devices that hold the controls at a position (the on-screen stick, any number of
 * gamepads) share ControlState's single "direct" writer (controls.ts). This mixer keeps one
 * contribution per device and writes their sum, so a gamepad resting at centre does not cancel
 * a finger on the touch stick, and vice versa. Pure: no DOM.
 *
 * It only writes while some device is deflected, or once when the last one lets go (to centre
 * the controls). While every device rests it writes nothing, so other direct writers (the e2e
 * hook's `setControls`) keep the values they set.
 */
import type { ControlState } from './controls';

/** What one device holds. Signs as in ControlState: pitch + = nose up, roll + = right, yaw + = nose right. */
export interface DirectAxes {
  pitch: number;
  roll: number;
  yaw: number;
  /** 0..1 wheel brakes. */
  brake: number;
  /** -1..1 pitch-trim rate, + = nose up. */
  trim: number;
}

export const NEUTRAL_AXES: Readonly<DirectAxes> = { pitch: 0, roll: 0, yaw: 0, brake: 0, trim: 0 };

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : 0;
}

function isNeutral(axes: DirectAxes): boolean {
  return axes.pitch === 0 && axes.roll === 0 && axes.yaw === 0 && axes.brake === 0 && axes.trim === 0;
}

/** The subset of ControlState the mixer writes (an interface so tests can pass a fake). */
export type DirectWriter = Pick<ControlState, 'setStick' | 'setRudder' | 'setBrake' | 'setTrim'>;

export class DirectInputMixer {
  private readonly sources = new Map<string, DirectAxes>();
  /** True while the last write held a non-neutral position. */
  private holding = false;

  constructor(private readonly controls: DirectWriter) {}

  /** Replaces what device `source` holds. Missing members are 0. */
  set(source: string, axes: Partial<DirectAxes>): void {
    this.sources.set(source, {
      pitch: clamp(axes.pitch ?? 0, -1, 1),
      roll: clamp(axes.roll ?? 0, -1, 1),
      yaw: clamp(axes.yaw ?? 0, -1, 1),
      brake: clamp(axes.brake ?? 0, 0, 1),
      trim: clamp(axes.trim ?? 0, -1, 1),
    });
  }

  /** Forgets a device (unplugged, hidden). Its share is taken out at the next `apply`. */
  release(source: string): void {
    this.sources.delete(source);
  }

  /** What device `source` holds now (neutral when unknown). */
  get(source: string): Readonly<DirectAxes> {
    return this.sources.get(source) ?? NEUTRAL_AXES;
  }

  /** The sum of every device, clamped to the control ranges. */
  get total(): DirectAxes {
    const sum: DirectAxes = { pitch: 0, roll: 0, yaw: 0, brake: 0, trim: 0 };
    for (const axes of this.sources.values()) {
      sum.pitch += axes.pitch;
      sum.roll += axes.roll;
      sum.yaw += axes.yaw;
      sum.brake += axes.brake;
      sum.trim += axes.trim;
    }
    return {
      pitch: clamp(sum.pitch, -1, 1),
      roll: clamp(sum.roll, -1, 1),
      yaw: clamp(sum.yaw, -1, 1),
      brake: clamp(sum.brake, 0, 1),
      trim: clamp(sum.trim, -1, 1),
    };
  }

  /**
   * Writes the sum to the controls (once per physics step). Writes while any device is
   * deflected (so a respawn, which centres the controls, cannot leave a held stick ignored) and
   * once more when all of them have let go; otherwise leaves the controls alone.
   */
  apply(): void {
    const total = this.total;
    const neutral = isNeutral(total);
    if (neutral && !this.holding) {
      return;
    }
    this.controls.setStick(total.pitch, total.roll);
    this.controls.setRudder(total.yaw);
    this.controls.setBrake(total.brake);
    this.controls.setTrim(total.trim);
    this.holding = !neutral;
  }
}
