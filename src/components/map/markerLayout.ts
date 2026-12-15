/**
 * Where the world map's DOM markers (landmarks, friends, the player) go on screen, and which
 * labels fit: every marker on the canvas is shown; labels are placed most important first, to
 * the right of their marker or else to its left, never over another marker, label or reserved
 * area. Pure, so it can be unit-tested; text widths come from the caller.
 */
import type { ScreenBox } from './drawMap';
import { toWorld, worldToScreen, type MapView } from './projection';

export interface MarkerInput {
  id: string;
  latDeg: number;
  lonDeg: number;
  /** Label text; none for a marker without a label (the player). */
  label?: string;
  /** Higher places its label first. */
  priority: number;
  /** Half the marker's size, pixels. */
  radiusPx: number;
}

export type LabelSide = 'right' | 'left';

export interface MarkerPlacement {
  sx: number;
  sy: number;
  /** null: no room for the label (or none wanted). */
  labelSide: LabelSide | null;
}

export interface MarkerLayout {
  placements: Map<string, MarkerPlacement>;
  /** The markers and the labels shown, for the canvas to keep its own labels clear of them. */
  boxes: ScreenBox[];
}

/** Gap between a marker's centre and its label. */
export const LABEL_OFFSET_PX = 16;
/** Label height and side padding (12 px text, see map.module.css .markerLabel). */
const LABEL_HEIGHT_PX = 20;
const LABEL_PADDING_PX = 12;
/** Markers this far off the canvas are still laid out (their labels can reach in). */
const MARGIN_PX = 40;

function overlaps(a: ScreenBox, b: ScreenBox): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

export function layoutMarkers(view: MapView, markers: readonly MarkerInput[], measure: (text: string) => number, reserved: readonly ScreenBox[] = []): MarkerLayout {
  const placements = new Map<string, MarkerPlacement>();
  const shown: (MarkerInput & { sx: number; sy: number })[] = [];
  const boxes: ScreenBox[] = [];
  for (const marker of markers) {
    const { sx, sy } = worldToScreen(view, toWorld(marker.latDeg, marker.lonDeg));
    if (sx < -MARGIN_PX || sy < -MARGIN_PX || sx > view.width + MARGIN_PX || sy > view.height + MARGIN_PX) {
      continue;
    }
    shown.push({ ...marker, sx, sy });
    placements.set(marker.id, { sx, sy, labelSide: null });
    boxes.push({ x0: sx - marker.radiusPx, y0: sy - marker.radiusPx, x1: sx + marker.radiusPx, y1: sy + marker.radiusPx });
  }

  const taken: ScreenBox[] = [...reserved, ...boxes];
  const byPriority = shown.filter((marker) => marker.label !== undefined && marker.label !== '').sort((a, b) => b.priority - a.priority);
  for (const marker of byPriority) {
    const width = measure(marker.label ?? '') + LABEL_PADDING_PX;
    const y0 = marker.sy - LABEL_HEIGHT_PX / 2;
    const y1 = marker.sy + LABEL_HEIGHT_PX / 2;
    const sides: [LabelSide, ScreenBox][] = [
      ['right', { x0: marker.sx + LABEL_OFFSET_PX, y0, x1: marker.sx + LABEL_OFFSET_PX + width, y1 }],
      ['left', { x0: marker.sx - LABEL_OFFSET_PX - width, y0, x1: marker.sx - LABEL_OFFSET_PX, y1 }],
    ];
    for (const [side, box] of sides) {
      if (box.x0 < 2 || box.x1 > view.width - 2 || box.y0 < 2 || box.y1 > view.height - 2) {
        continue;
      }
      // (A label starts LABEL_OFFSET_PX from its marker's centre, clear of its own marker.)
      if (taken.some((other) => overlaps(box, other))) {
        continue;
      }
      taken.push(box);
      boxes.push(box);
      placements.set(marker.id, { sx: marker.sx, sy: marker.sy, labelSide: side });
      break;
    }
  }
  return { placements, boxes };
}
