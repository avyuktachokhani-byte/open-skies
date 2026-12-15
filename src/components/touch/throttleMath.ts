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
