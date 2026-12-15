/**
 * The on-screen flight controls' share of the controls (the React side is
 * src/components/touch/). Pure: no DOM; the components call these methods from their pointer
 * handlers and the Engine steps it with the physics.
 *
 *  - Stick: the position the finger holds, already shaped (axisShaping.ts `touchStickReading`).
 *  - Rudder buttons: on/off like keys, so the pedal deflection ramps in and out with the same
 *    smoothing as the rudder keys (smoothing.ts) instead of kicking the aircraft sideways.
 *  - Brake button: full wheel brakes while held.
 * Levers (throttle, flaps, gear, parking brake) are set on ControlState directly by the
 * components; they have no "held" state to share.
 * Settings > Controls > Invert pitch flips the stick's pitch on its way to the aircraft
 * (`setInvertPitch`): pushing the finger up then raises the nose.
 */
import type { DirectInputMixer } from './directInput';
import { AxisSmoother, YAW_SMOOTHING } from './smoothing';

/** Mixer source name of the on-screen controls. */
export const TOUCH_SOURCE = 'touch';

export type RudderDirection = -1 | 0 | 1;

/** What the on-screen controls hold right now (tests and the e2e hook read this). */
export interface TouchInputState {
  /** -1..1 as the finger holds it, + = nose up (Invert pitch not applied: see `pitchInverted`). */
  pitch: number;
  /** -1..1, + = roll right. */
  roll: number;
  /** Rudder button held: -1 left, 1 right, 0 none. */
  rudderButton: RudderDirection;
  /** Smoothed rudder deflection, -1..1, + = nose right. */
  yaw: number;
  /** Wheel-brake button held. */
  brake: boolean;
  /** A finger is on the stick. */
  stickHeld: boolean;
}

export class TouchInput {
  private pitch = 0;
  private roll = 0;
  private stickHeld = false;
  private rudderButton: RudderDirection = 0;
  private brake = false;
  private enabled = true;
  private invertPitch = false;
  private readonly yaw = new AxisSmoother(YAW_SMOOTHING);

  constructor(private readonly mixer: Pick<DirectInputMixer, 'set' | 'release'>) {}

  /** Holds the stick (shaped deflection, -1..1; pitch + = nose up, roll + = right). */
  setStick(pitch: number, roll: number): void {
    this.pitch = Number.isFinite(pitch) ? Math.min(Math.max(pitch, -1), 1) : 0;
    this.roll = Number.isFinite(roll) ? Math.min(Math.max(roll, -1), 1) : 0;
    this.stickHeld = true;
  }

  /** The finger left the stick: it springs back to the centre. */
  releaseStick(): void {
    this.pitch = 0;
    this.roll = 0;
    this.stickHeld = false;
  }

  /** A rudder button pressed (-1 left, 1 right) or released (0). */
  setRudder(direction: RudderDirection): void {
    this.rudderButton = direction;
  }

  setBrake(held: boolean): void {
    this.brake = held;
  }

  /** false (default): pulling the finger down raises the nose, like a control column. true: the other way round. */
  setInvertPitch(invert: boolean): void {
    this.invertPitch = invert;
  }

  /** Invert pitch is on: the aircraft gets the opposite of `state.pitch`. */
  get pitchInverted(): boolean {
    return this.invertPitch;
  }

  /** Lets go of everything (controls hidden, a menu opened, focus lost). */
  releaseAll(): void {
    this.releaseStick();
    this.rudderButton = 0;
    this.brake = false;
    this.yaw.reset();
    this.mixer.release(TOUCH_SOURCE);
  }

  /** false while a menu or dialog is open: everything is let go and nothing is applied. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.releaseAll();
    }
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  get state(): TouchInputState {
    return {
      pitch: this.pitch,
      roll: this.roll,
      rudderButton: this.rudderButton,
      yaw: this.yaw.value,
      brake: this.brake,
      stickHeld: this.stickHeld,
    };
  }

  /** Advances the rudder ramp by `dt` seconds and writes the held positions (once per physics step). */
  step(dt: number): void {
    if (!this.enabled) {
      return;
    }
    const yaw = this.yaw.update(dt, this.rudderButton);
    const pitch = this.invertPitch ? -this.pitch : this.pitch;
    this.mixer.set(TOUCH_SOURCE, { pitch: pitch + 0, roll: this.roll, yaw, brake: this.brake ? 1 : 0 });
  }
}
