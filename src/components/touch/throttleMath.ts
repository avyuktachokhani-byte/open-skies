/** Throttle slider geometry. Pure: unit-tested in tests/unit/input. */

/**
 * Throttle position (0..1) for a finger at `clientY` on a vertical track (top = full power).
 * `insetPx` is the travel lost at each end (half the handle), so 0 and 1 sit where the
 * handle's centre can go. Outside the track the value stops at 0 or 1.
 */
export function throttleAtY(clientY: number, trackTop: number, trackHeight: number, insetPx: number): number {
  const travel = trackHeight - 2 * insetPx;
  if (!(travel > 0) || !Number.isFinite(clientY)) {
    return 0;
  }
  const value = 1 - (clientY - trackTop - insetPx) / travel;
  return Math.min(Math.max(value, 0), 1);
}

/**
 * Which side of the MIL detent a touch stroke starts on (design.md 3.5): -1 below, 1 above (in
 * the afterburner), 0 exactly at it or without a detent. A stroke cannot cross the detent.
 */
export function throttleGate(lever: number, detent: number | null): -1 | 0 | 1 {
  if (detent === null || Math.abs(lever - detent) < DETENT_EPSILON) {
    return 0;
  }
  return lever < detent ? -1 : 1;
}

/** `value` held on the stroke's side of the detent (0..1). */
export function gateThrottle(value: number, detent: number | null, gate: -1 | 0 | 1): number {
  const clamped = Math.min(Math.max(value, 0), 1);
  if (detent === null || gate === 0) {
    return clamped;
  }
  return gate < 0 ? Math.min(clamped, detent) : Math.max(clamped, detent);
}

/** Spoken value of the lever: percent, or (with a detent) percent of military power / afterburner. */
export function throttleValueText(lever: number, detent: number | null): string {
  if (detent === null) {
    return `${Math.round(lever * 100)} percent`;
  }
  if (Math.abs(lever - detent) < DETENT_EPSILON) {
    return 'military power';
  }
  if (lever < detent) {
    return `${Math.round((100 * lever) / detent)} percent military power`;
  }
  return `afterburner ${Math.round((100 * (lever - detent)) / (1 - detent))} percent`;
}

/** Lever positions closer than this to the detent count as at it (the slider reads a rounded lever). */
/**
 * What the handle shows, on the HUD's scale (hudModel throttleText) so the two always agree:
 * percent of the lever's travel; with a detent, percent of military power below it, "MIL" at it
 * and percent of the afterburner range above it (the handle is then in the track's AB zone).
 * `percent` says whether the number carries a "%".
 */
export function throttleHandleText(lever: number, detent: number | null): { text: string; percent: boolean } {
  const value = Math.min(Math.max(Number.isFinite(lever) ? lever : 0, 0), 1);
  if (detent === null) {
    return { text: String(Math.round(value * 100)), percent: true };
  }
  if (Math.abs(value - detent) < DETENT_EPSILON) {
    return { text: 'MIL', percent: false };
  }
  if (value < detent) {
    return { text: String(Math.round((100 * value) / detent)), percent: true };
  }
  return { text: String(Math.round((100 * (value - detent)) / (1 - detent))), percent: true };
}

const DETENT_EPSILON = 5e-4;
