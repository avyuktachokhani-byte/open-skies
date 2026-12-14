/**
 * Turns on/off keys into usable stick deflection. Pure: no DOM.
 *
 * A key is all or nothing, an aircraft wants small, smooth inputs. So keyboard deflection
 *   - ramps in while a key is held (slowly at first: a tap gives a nudge, not a kick),
 *   - returns to centre quickly when the key is released,
 *   - and, with realistic handling (where the stick moves the control surfaces directly), is
 *     limited at speed: a surface's power grows with the square of the airspeed, so full
 *     keyboard deflection at cruise would be violent. The limit follows (reference speed /
 *     airspeed) ^ exponent, never below a floor.
 * With assisted handling the stick commands a rate that the flight model already scales, so
 * no speed limit is applied there.
 */

export interface AxisSmoothing {
  /** Deflection per second gained while a key is held (at the start of the ramp). */
  attackPerS: number;
  /** Extra deflection rate per unit of deflection already reached: the ramp accelerates. */
  attackGain: number;
  /** Deflection per second lost after release. */
  releasePerS: number;
  /** Exponent of the speed limit (0 = none). */
  speedExponent: number;
  /** Smallest speed limit. */
  minAuthority: number;
}

export const PITCH_SMOOTHING: AxisSmoothing = {
  attackPerS: 1.1,
  attackGain: 2.4,
  releasePerS: 4.5,
  speedExponent: 1.6,
  minAuthority: 0.22,
};

export const ROLL_SMOOTHING: AxisSmoothing = {
  attackPerS: 1.6,
  attackGain: 2.8,
  releasePerS: 5.5,
  speedExponent: 1.0,
  minAuthority: 0.35,
};

export const YAW_SMOOTHING: AxisSmoothing = {
  attackPerS: 1.4,
  attackGain: 2.2,
  releasePerS: 4.5,
  speedExponent: 1.2,
  minAuthority: 0.3,
};

/**
 * Largest keyboard deflection (0..1) at an airspeed.
 * @param iasMs indicated airspeed, m/s.
 * @param referenceMs speed up to which full deflection is allowed (about 1.5 x the stall speed).
 */
export function speedAuthority(iasMs: number, referenceMs: number, smoothing: AxisSmoothing): number {
  if (smoothing.speedExponent <= 0 || !(iasMs > referenceMs) || !(referenceMs > 0)) {
    return 1;
  }
  return Math.max(smoothing.minAuthority, Math.pow(referenceMs / iasMs, smoothing.speedExponent));
}

/** One stick axis driven by a pair of keys. */
export class AxisSmoother {
  private current = 0;

  constructor(private readonly smoothing: AxisSmoothing) {}

  /** Present deflection, -1..1. */
  get value(): number {
    return this.current;
  }

  /** Centres the axis at once (focus lost, respawn). */
  reset(): void {
    this.current = 0;
  }

  /**
   * Advances by `dt` seconds.
   * @param direction -1, 0 or +1: which key of the pair is held (0 = none, or both).
   * @param authority largest deflection allowed right now, 0..1 (see `speedAuthority`).
   * @returns the new deflection.
   */
  update(dt: number, direction: number, authority = 1): number {
    const { attackPerS, attackGain, releasePerS } = this.smoothing;
    const limit = Math.min(Math.max(authority, 0), 1);
    let value = this.current;
    if (direction === 0) {
      const step = releasePerS * dt;
      value = Math.abs(value) <= step ? 0 : value - Math.sign(value) * step;
    } else if (value * direction < 0) {
      // Reversal: unwind the opposite deflection at the release rate first.
      const step = releasePerS * dt;
      value = Math.abs(value) <= step ? 0 : value + direction * step;
    } else {
      const magnitude = Math.abs(value);
      value =
        magnitude > limit
          ? // The limit dropped (the aircraft sped up): ease down to it, never jump.
            direction * Math.max(limit, magnitude - releasePerS * dt)
          : direction * Math.min(limit, magnitude + (attackPerS + attackGain * magnitude) * dt);
    }
    this.current = Math.min(Math.max(value, -1), 1);
    return this.current;
  }
}
