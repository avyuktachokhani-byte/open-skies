/**
 * ControlState: where the pilot's controls are right now. Every input device writes here
 * (keyboard today; touch and gamepad write through the same methods) and the flight system
 * reads one `ControlInput` per physics step with `toInput`. Pure: no DOM.
 *
 * Stick, rudder, brake and trim have two writers that add up: the keyboard (already smoothed,
 * see smoothing.ts) and a "direct" one for devices that give a position themselves (touch
 * stick, gamepad, tests). Levers (throttle, flaps, gear, spoilers, parking brake) are single
 * values that anyone may move.
 *
 * Signs follow `ControlInput` (src/sim/types.ts): pitch + = stick back = nose up, roll + =
 * right, yaw + = nose right.
 */
import type { ControlInput } from '@/sim/types';

export interface AircraftControlsLayout {
  /** Number of flap detents (AircraftSpec.flaps.length). */
  flapDetents: number;
  gearRetractable: boolean;
  hasSpoilers: boolean;
  /**
   * Afterburning types: the lever position of the MIL detent (the afterburner lies above it).
   * Absent or null: no detent.
   */
  throttleDetent?: number | null;
}

/** Lever positions a flight-model reset asks the input layer to adopt. */
export interface LeverPositions {
  throttle: number;
  flapIndex: number;
  gearDown: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : 0;
}

export class ControlState {
  private layout: AircraftControlsLayout = { flapDetents: 1, gearRetractable: false, hasSpoilers: false };

  private keyPitch = 0;
  private keyRoll = 0;
  private keyYaw = 0;
  private keyBrake = 0;
  private keyTrim = 0;

  private directPitch = 0;
  private directRoll = 0;
  private directYaw = 0;
  private directBrake = 0;
  private directTrim = 0;

  private throttleLever = 0;
  /** The present throttle stroke (design.md 3.5): its direction, and whether it stopped at MIL. */
  private strokeDir: -1 | 0 | 1 = 0;
  private strokeBlocked = false;
  private adjustedThisStep = false;
  private flapLever = 0;
  private gearLever = true;
  private spoilerLever = 0;
  private parking = false;

  /** Tells the controls which levers the current aircraft has; out-of-range levers are pulled back in. */
  configure(layout: AircraftControlsLayout): void {
    this.layout = { ...layout, flapDetents: Math.max(1, Math.round(layout.flapDetents)) };
    this.flapLever = clamp(this.flapLever, 0, this.layout.flapDetents - 1);
    if (!layout.gearRetractable) {
      this.gearLever = true;
    }
    if (!layout.hasSpoilers) {
      this.spoilerLever = 0;
    }
  }

  // --- combined positions -------------------------------------------------------------------

  /** -1..1, positive = nose up. */
  get pitch(): number {
    return clamp(this.keyPitch + this.directPitch, -1, 1);
  }

  /** -1..1, positive = roll right. */
  get roll(): number {
    return clamp(this.keyRoll + this.directRoll, -1, 1);
  }

  /** -1..1, positive = nose right. */
  get yaw(): number {
    return clamp(this.keyYaw + this.directYaw, -1, 1);
  }

  /** 0..1 lever position. */
  get throttle(): number {
    return this.throttleLever;
  }

  /** 0..1 wheel brakes being applied (1 while the parking brake is set). */
  get brake(): number {
    return this.parking ? 1 : clamp(this.keyBrake + this.directBrake, 0, 1);
  }

  get parkingBrake(): boolean {
    return this.parking;
  }

  get flapIndex(): number {
    return this.flapLever;
  }

  get gearDown(): boolean {
    return this.gearLever;
  }

  /** 0..1 speedbrake lever. */
  get spoiler(): number {
    return this.spoilerLever;
  }

  /** -1..1 trim rate demand, positive = nose up. */
  get pitchTrim(): number {
    return clamp(this.keyTrim + this.directTrim, -1, 1);
  }

  // --- keyboard writer (KeyboardInput only) -------------------------------------------------

  setKeyboardAxes(pitch: number, roll: number, yaw: number): void {
    this.keyPitch = clamp(pitch, -1, 1);
    this.keyRoll = clamp(roll, -1, 1);
    this.keyYaw = clamp(yaw, -1, 1);
  }

  setKeyboardBrake(brake: number): void {
    this.keyBrake = clamp(brake, 0, 1);
  }

  setKeyboardTrim(trim: number): void {
    this.keyTrim = clamp(trim, -1, 1);
  }

  // --- direct writer (touch stick, gamepad, tests) ------------------------------------------

  /** Holds the stick at a position until changed: pitch + = back (nose up), roll + = right. */
  setStick(pitch: number, roll: number): void {
    this.directPitch = clamp(pitch, -1, 1);
    this.directRoll = clamp(roll, -1, 1);
  }

  /** Holds the rudder pedals at a position: + = nose right. */
  setRudder(yaw: number): void {
    this.directYaw = clamp(yaw, -1, 1);
  }

  /** Holds the wheel brakes at 0..1. */
  setBrake(brake: number): void {
    this.directBrake = clamp(brake, 0, 1);
  }

  /** Holds a pitch-trim rate demand, -1..1. */
  setTrim(trim: number): void {
    this.directTrim = clamp(trim, -1, 1);
  }

  // --- levers -------------------------------------------------------------------------------

  /** Puts the lever at a position (absolute, through the detent; touch slider, tests, spawns). */
  setThrottle(throttle: number): void {
    this.throttleLever = clamp(throttle, 0, 1);
    this.strokeDir = 0;
    this.strokeBlocked = false;
  }

  /**
   * Moves the lever by `delta` (keyboard and gamepad rates). With a MIL detent, a stroke (moves in
   * one direction on consecutive steps) that reaches the detent stops there: going on into the
   * afterburner, or back out of it, takes a new stroke. A step without a move ends the stroke.
   */
  adjustThrottle(delta: number): void {
    if (!(delta !== 0) || !Number.isFinite(delta)) return;
    const dir = delta > 0 ? 1 : -1;
    if (dir !== this.strokeDir) {
      this.strokeDir = dir;
      this.strokeBlocked = false;
    }
    this.adjustedThisStep = true;
    const detent = this.layout.throttleDetent ?? null;
    if (detent === null) {
      this.throttleLever = clamp(this.throttleLever + delta, 0, 1);
      return;
    }
    if (this.strokeBlocked) return;
    const from = this.throttleLever;
    const to = clamp(from + delta, 0, 1);
    // Reaching the detent exactly also ends the stroke there (else the next step would pass it).
    if ((dir > 0 && from < detent && to >= detent) || (dir < 0 && from > detent && to <= detent)) {
      this.throttleLever = detent;
      this.strokeBlocked = true;
      return;
    }
    this.throttleLever = to;
  }

  setFlapIndex(index: number): void {
    this.flapLever = clamp(Math.round(index), 0, this.layout.flapDetents - 1);
  }

  /** Moves the flap lever by whole detents: +1 = one notch down (more flap). */
  stepFlaps(detents: number): void {
    this.setFlapIndex(this.flapLever + detents);
  }

  /** Moves the gear lever. Ignored (stays down) on fixed-gear aircraft. */
  setGear(down: boolean): void {
    this.gearLever = this.layout.gearRetractable ? down : true;
  }

  toggleGear(): void {
    this.setGear(!this.gearLever);
  }

  /** Moves the speedbrake lever, 0..1. Ignored on aircraft without spoilers. */
  setSpoiler(position: number): void {
    this.spoilerLever = this.layout.hasSpoilers ? clamp(position, 0, 1) : 0;
  }

  /** Fully out when retracted (or partly out), fully in otherwise. */
  toggleSpoilers(): void {
    this.setSpoiler(this.spoilerLever > 0.5 ? 0 : 1);
  }

  setParkingBrake(set: boolean): void {
    this.parking = set;
  }

  toggleParkingBrake(): void {
    this.parking = !this.parking;
  }

  /** Takes over the lever positions a spawn or reset left the aircraft in, and centres the stick. */
  adopt(levers: LeverPositions, parkingBrake: boolean): void {
    this.setThrottle(levers.throttle);
    this.setFlapIndex(levers.flapIndex);
    this.setGear(levers.gearDown);
    this.spoilerLever = 0;
    this.parking = parkingBrake;
    this.centre();
  }

  /** Lets go of stick, rudder, brakes and trim on every device (levers stay where they are). */
  centre(): void {
    this.keyPitch = 0;
    this.keyRoll = 0;
    this.keyYaw = 0;
    this.keyBrake = 0;
    this.keyTrim = 0;
    this.directPitch = 0;
    this.directRoll = 0;
    this.directYaw = 0;
    this.directBrake = 0;
    this.directTrim = 0;
  }

  /** Writes the demands for one physics step into `out` (once per step: it also ends a throttle stroke). */
  toInput(out: ControlInput): ControlInput {
    if (!this.adjustedThisStep) {
      this.strokeDir = 0;
      this.strokeBlocked = false;
    }
    this.adjustedThisStep = false;
    out.pitch = this.pitch;
    out.roll = this.roll;
    out.yaw = this.yaw;
    out.throttle = this.throttleLever;
    out.brake = this.brake;
    out.flapIndex = this.flapLever;
    out.gearDown = this.gearLever;
    out.spoiler = this.spoilerLever;
    out.pitchTrim = this.pitchTrim;
    return out;
  }
}

export function createControlInput(): ControlInput {
  return {
    pitch: 0,
    roll: 0,
    yaw: 0,
    throttle: 0,
    brake: 0,
    flapIndex: 0,
    gearDown: true,
    spoiler: 0,
    pitchTrim: 0,
  };
}
