/**
 * Which toolbar buttons sit on the bar and which go into the "More" list. Pure: unit-tested in
 * tests/unit/ui/toolbar.test.ts.
 */

/** Narrow screens (phones in portrait): the bar holds at most this many buttons before "More" appears. */
export const COMPACT_MAX_BUTTONS = 4;

export interface Arrangeable {
  order: number;
  pinned?: boolean;
}

/**
 * Sorts the items left to right by `order`. On a narrow screen with more than
 * COMPACT_MAX_BUTTONS items, only the pinned ones stay on the bar and the rest go into "More".
 */
export function arrangeToolbar<T extends Arrangeable>(items: readonly T[], compact: boolean): { bar: T[]; more: T[] } {
  const sorted = [...items].sort((a, b) => a.order - b.order);
  if (!compact || sorted.length <= COMPACT_MAX_BUTTONS) {
    return { bar: sorted, more: [] };
  }
  return { bar: sorted.filter((item) => item.pinned === true), more: sorted.filter((item) => item.pinned !== true) };
}
