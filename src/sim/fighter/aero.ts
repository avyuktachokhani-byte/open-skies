/**
 * Mach dependence of the fighter aerodynamics (design.md 2.4-2.6).
 *
 * Lift-curve slope: the planform ratio r(M) of DATCOM's subsonic (Helmbold-Diederich) form below
 * Mach 0.9 and of supersonic linear theory with tip relief (capped by slender-wing theory) above
 * Mach 1.2, joined by a cubic Hermite blend. Written so that nothing is singular at Mach 1:
 *   M <= 0.9:  r = 2 pi A / (2 + sqrt(4 + (A/kappa)^2 (beta^2 + tan^2 Lc)))
 *   M >= 1.2:  r = min((4 / beta)(1 - 1/(2 A beta)), pi A / 2)
 * (Raymer, "Aircraft Design: A Conceptual Approach", ch. 12; USAF DATCOM sec. 4.1.3.2). The
 * complete aircraft's slope is the published / fitted low-speed slope scaled by r(M) / r(0).
 *
 * Induced drag: leading-edge-suction form K = S/(pi A) + (1 - S)/CLalpha (Raymer ch. 12.6) up to
 * Mach 1; above it the supersonic drag-due-to-lift form K = A (M^2 - 1) cos(L_LE) / (4 A sqrt(M^2 - 1)
 * - 2), which reproduces the only published supersonic K of the five types to three digits (the
 * F-16's 0.128 / 0.252 / 0.367 at Mach 1.05 / 1.5 / 2.0: Yechout et al., "Introduction to Aircraft
 * Flight Mechanics", AIAA 2003, Table 1.2, from Brandt et al. 1997).
 */

import type { FighterAeroParams } from './params';

const DEG = Math.PI / 180;

type Planform = FighterAeroParams['planform'];

function subsonicRatio(p: Planform, mach: number): number {
  const beta2 = 1 - mach * mach;
  const tanL = Math.tan(p.sweepHalfChordDeg * DEG);
  const a = p.aspectRatio / p.kappa;
  return (2 * Math.PI * p.aspectRatio) / (2 + Math.sqrt(4 + a * a * (beta2 + tanL * tanL)));
}

function supersonicRatio(p: Planform, mach: number): number {
  const beta = Math.sqrt(mach * mach - 1);
  const linear = (4 / beta) * (1 - 1 / (2 * p.aspectRatio * beta));
  const slender = (Math.PI * p.aspectRatio) / 2;
  return linear < slender ? linear : slender;
}

/** Lift-curve slope of the planform, per rad, at a Mach number (finite and positive for 0 <= M <= 3). */
export function liftSlopeRatio(p: Planform, mach: number): number {
  const m = mach < 0 ? 0 : mach;
  if (m <= 0.9) return subsonicRatio(p, m);
  if (m >= 1.2) return supersonicRatio(p, m);
  // Cubic Hermite between the two theories (values and slopes at 0.9 and 1.2).
  const dm = 0.01;
  const y0 = subsonicRatio(p, 0.9);
  const y1 = supersonicRatio(p, 1.2);
  const s0 = (subsonicRatio(p, 0.9) - subsonicRatio(p, 0.9 - dm)) / dm;
  const s1 = (supersonicRatio(p, 1.2 + dm) - supersonicRatio(p, 1.2)) / dm;
  const h = 0.3;
  const t = (m - 0.9) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * s0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * s1;
}

/** Lift-curve slope of the complete aircraft at each Mach knot, per rad. */
export function buildLiftSlopeTable(aero: Pick<FighterAeroParams, 'mach' | 'planform' | 'liftSlope0'>): number[] {
  const r0 = liftSlopeRatio(aero.planform, 0);
  return aero.mach.map((m) => (aero.liftSlope0 * liftSlopeRatio(aero.planform, m)) / r0);
}

/** Induced-drag factor for a leading-edge suction S and lift slope (per rad). */
export function inducedFactor(suction: number, aspectRatio: number, liftSlope: number): number {
  return suction / (Math.PI * aspectRatio) + (1 - suction) / liftSlope;
}

/**
 * Generic leading-edge suction against Mach (design.md 2.5, ESTIMATE): `s0` up to Mach 0.9, half
 * of it at Mach 1.2, none once the leading edge is supersonic (M >= 1/sin(leading-edge sweep)),
 * linear in between.
 */
export function genericSuction(mach: readonly number[], s0: number, leadingEdgeSweepDeg: number): number[] {
  const mSonicEdge = 1 / Math.sin(leadingEdgeSweepDeg * DEG);
  return mach.map((m) => {
    if (m <= 0.9) return s0;
    if (m <= 1.2) return s0 * (1 - (0.5 * (m - 0.9)) / 0.3);
    if (m >= mSonicEdge) return 0;
    return 0.5 * s0 * (1 - (m - 1.2) / (mSonicEdge - 1.2));
  });
}

/** Control power relative to Mach 0 from the lift slope: the slope ratio, capped at 1 above Mach 1. */
export function controlPowerFromLiftSlope(aero: FighterAeroParams): number[] {
  return buildLiftSlopeTable(aero).map((v, i) => {
    const ratio = v / aero.liftSlope0;
    return aero.mach[i] > 1 && ratio > 1 ? 1 : ratio;
  });
}

/**
 * Supersonic drag-due-to-lift factor K = A (M^2 - 1) cos(L_LE) / (4 A sqrt(M^2 - 1) - 2). Valid from
 * the Mach number where sqrt(M^2 - 1) = 1/A (the denominator is 2 there and K = cos(L_LE) / (2 A));
 * below that it is not defined (NaN).
 */
export function supersonicInducedFactor(aspectRatio: number, leadingEdgeSweepDeg: number, mach: number): number {
  const b2 = mach * mach - 1;
  const b = b2 > 0 ? Math.sqrt(b2) : 0;
  if (b * aspectRatio < 1 - 1e-9) return Number.NaN;
  return (aspectRatio * b2 * Math.cos(leadingEdgeSweepDeg * DEG)) / (4 * aspectRatio * b - 2);
}

/** Lowest Mach at which `supersonicInducedFactor` is defined: sqrt(1 + 1/A^2). */
export function supersonicInducedValidMach(aspectRatio: number): number {
  return Math.sqrt(1 + 1 / (aspectRatio * aspectRatio));
}

/**
 * The induced-drag parameter S on every Mach knot (FighterAeroParams.suction): the leading-edge
 * suction `lesSuction` up to Mach 1; from the Mach where the supersonic form is defined, the value
 * of S that makes K = S/(pi A) + (1 - S)/CLalpha equal to `supersonicInducedFactor` with the knot's
 * own lift slope; in between, K linear in Mach from its Mach 1 value to the supersonic form's first
 * value (continuous). Above Mach 1 S may be negative (K above 1/CLalpha).
 */
export function inducedDragTable(aero: Pick<FighterAeroParams, 'mach' | 'planform' | 'liftSlope0'>, lesSuction: readonly number[]): number[] {
  const { mach, planform } = aero;
  if (lesSuction.length !== mach.length) throw new Error('inducedDragTable: one suction value per Mach knot');
  const slopes = buildLiftSlopeTable(aero);
  const A = planform.aspectRatio;
  const mv = supersonicInducedValidMach(A);
  // The supersonic form's first value (sqrt(M^2 - 1) = 1/A): cos(L_LE) / (2 A).
  const kv = Math.cos(planform.sweepLeadingEdgeDeg * DEG) / (2 * A);
  // K at Mach 1 from the leading-edge-suction form: S linear between the knots around Mach 1, CLalpha exact.
  let j = 0;
  while (j < mach.length - 2 && mach[j + 1] < 1) j++;
  const s1 = lesSuction[j] + ((lesSuction[j + 1] - lesSuction[j]) * (1 - mach[j])) / (mach[j + 1] - mach[j]);
  const k1 = inducedFactor(s1, A, (aero.liftSlope0 * liftSlopeRatio(planform, 1)) / liftSlopeRatio(planform, 0));
  return mach.map((m, i) => {
    if (m <= 1) return lesSuction[i];
    const k = m >= mv ? supersonicInducedFactor(A, planform.sweepLeadingEdgeDeg, m) : k1 + ((kv - k1) * (m - 1)) / (mv - 1);
    // Solve K = S/(pi A) + (1 - S)/CLalpha for S.
    const inv = 1 / slopes[i];
    return (inv - k) / (inv - 1 / (Math.PI * A));
  });
}
