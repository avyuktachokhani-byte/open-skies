/**
 * Name tags of the other players' aircraft: a small glass label with the nickname and the
 * distance, drawn above each aircraft as an HTML element over the 3D view (crisp text at any
 * size, unlike text rendered into the WebGL scene).
 *
 * Readability rules (pure, unit-tested in tests/unit/multiplayer/tags.test.ts):
 *  - the label keeps a constant, legible text size; it shrinks only a little with distance
 *    (scale 1 within TAG_SCALE_NEAR_M, down to TAG_SCALE_MIN at TAG_SCALE_FAR_M and beyond);
 *  - it fades out between TAG_FADE_START_M and TAG_MAX_DISTANCE_M and is hidden beyond;
 *  - it is hidden when the aircraft is behind the camera or off screen;
 *  - nearer aircraft's tags are drawn on top of farther ones.
 * The layer sits between the 3D canvas and the cockpit overlay, so in the cockpit view the
 * instrument panel hides tags behind it and the windows show them.
 */
import { formatDistance, formatNumber, metresToFeet, type UnitSystem } from '@/lib/units';

/** Tags are hidden beyond this distance from the camera, metres. */
export const TAG_MAX_DISTANCE_M = 80_000;
/** Tags start to fade out at this distance, metres. */
export const TAG_FADE_START_M = 40_000;
/** Full size up to this distance, metres. */
export const TAG_SCALE_NEAR_M = 1_000;
/** Smallest size reached at this distance, metres. */
export const TAG_SCALE_FAR_M = 20_000;
export const TAG_SCALE_MIN = 0.8;
/** A tag whose anchor is this far outside the viewport (CSS px) is hidden. */
export const TAG_OFFSCREEN_MARGIN_PX = 24;

export interface TagInput {
  /**
   * Where the point just above the aircraft lands in the viewport, CSS pixels from the top left;
   * null when it cannot be projected (behind the camera).
   */
  screen: { x: number; y: number } | null;
  /** True when the aircraft is in front of the camera (its direction within 90° of the view direction). */
  inFront: boolean;
  /** Distance from the camera to the aircraft, metres. */
  cameraDistanceM: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface TagLayout {
  visible: boolean;
  /** Anchor of the tag (its bottom centre), CSS pixels. */
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

const HIDDEN: TagLayout = { visible: false, x: 0, y: 0, scale: 1, opacity: 0 };

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** Where and how to draw one tag (see the rules at the top of the file). */
export function layoutTag(input: TagInput): TagLayout {
  const { screen, inFront, cameraDistanceM: distance, viewportWidth: width, viewportHeight: height } = input;
  if (
    screen === null ||
    !inFront ||
    !Number.isFinite(distance) ||
    distance >= TAG_MAX_DISTANCE_M ||
    !Number.isFinite(screen.x) ||
    !Number.isFinite(screen.y)
  ) {
    return HIDDEN;
  }
  const margin = TAG_OFFSCREEN_MARGIN_PX;
  if (screen.x < -margin || screen.x > width + margin || screen.y < -margin || screen.y > height + margin) {
    return HIDDEN;
  }
  const scaleT = clamp01((distance - TAG_SCALE_NEAR_M) / (TAG_SCALE_FAR_M - TAG_SCALE_NEAR_M));
  const fadeT = clamp01((distance - TAG_FADE_START_M) / (TAG_MAX_DISTANCE_M - TAG_FADE_START_M));
  return {
    visible: true,
    x: screen.x,
    y: screen.y,
    scale: 1 - (1 - TAG_SCALE_MIN) * scaleT,
    opacity: 1 - fadeT,
  };
}

/**
 * Distance to another aircraft for its tag and the player list: short ranges in metres or feet
 * (rounded to 10), longer ones in the player's distance unit ("650 m", "2,130 ft", "3.4 nm").
 */
export function formatRange(metres: number, units: UnitSystem): string {
  if (!Number.isFinite(metres) || metres < 0) {
    return '--';
  }
  if (units === 'metric') {
    return metres < 1_000 ? `${formatNumber(Math.round(metres / 10) * 10)} m` : formatDistance(metres, units);
  }
  // Half a nautical mile / statute mile and below: feet read better than "0.2 nm".
  const feet = metresToFeet(metres);
  const shortLimitM = units === 'aviation' ? 926 : 804.672;
  return metres < shortLimitM ? `${formatNumber(Math.round(feet / 10) * 10)} ft` : formatDistance(metres, units);
}

export interface TagContent {
  id: string;
  name: string;
  range: string;
  layout: TagLayout;
}

interface TagElement {
  root: HTMLDivElement;
  name: HTMLSpanElement;
  range: HTMLSpanElement;
  shownName: string;
  shownRange: string;
}

const LAYER_STYLE = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;';
const TAG_STYLE = [
  'position:absolute',
  'left:0',
  'top:0',
  'display:flex',
  'align-items:baseline',
  'gap:6px',
  'max-width:220px',
  'padding:3px 9px 4px',
  'border:1px solid rgba(255,255,255,0.18)',
  'border-radius:999px',
  'background:rgba(10,14,20,0.72)',
  'color:#e8eef5',
  'font:600 13px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif',
  'white-space:nowrap',
  'box-shadow:0 2px 8px rgba(0,0,0,0.35)',
  'transform-origin:50% 100%',
  'will-change:transform,opacity',
].join(';');
const NAME_STYLE = 'overflow:hidden;text-overflow:ellipsis;';
const RANGE_STYLE =
  'color:#4cc2ff;font:600 12px/1.25 ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-variant-numeric:tabular-nums;';

/**
 * The HTML layer that holds the tags. `update` is called once per rendered frame with every tag
 * to show; elements are reused, and text is rewritten only when it changes.
 */
export class RemoteAircraftTags {
  readonly element: HTMLDivElement;
  private readonly tags = new Map<string, TagElement>();

  /** @param container the 3D view's container; `after` is the element the layer goes right after (the 3D widget). */
  constructor(container: Element, after: Element | null) {
    const layer = document.createElement('div');
    layer.dataset.testid = 'remote-tags';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = LAYER_STYLE;
    container.insertBefore(layer, after !== null && after.parentNode === container ? after.nextSibling : null);
    this.element = layer;
  }

  update(contents: readonly TagContent[]): void {
    const seen = new Set<string>();
    // Farthest first, so nearer tags paint over them.
    contents.forEach((content, index) => {
      seen.add(content.id);
      let tag = this.tags.get(content.id);
      if (tag === undefined) {
        tag = this.create(content.id);
        this.tags.set(content.id, tag);
      }
      const { layout } = content;
      if (!layout.visible) {
        if (tag.root.style.display !== 'none') {
          tag.root.style.display = 'none';
        }
        return;
      }
      if (tag.shownName !== content.name) {
        tag.name.textContent = content.name;
        tag.shownName = content.name;
      }
      if (tag.shownRange !== content.range) {
        tag.range.textContent = content.range;
        tag.shownRange = content.range;
      }
      tag.root.style.display = 'flex';
      tag.root.style.zIndex = String(contents.length - index);
      tag.root.style.opacity = layout.opacity.toFixed(3);
      // Bottom centre of the tag on the anchor point.
      tag.root.style.transform = `translate(${layout.x.toFixed(1)}px, ${layout.y.toFixed(1)}px) translate(-50%, -100%) scale(${layout.scale.toFixed(3)})`;
    });
    for (const [id, tag] of this.tags) {
      if (!seen.has(id)) {
        tag.root.remove();
        this.tags.delete(id);
      }
    }
  }

  dispose(): void {
    this.tags.clear();
    this.element.remove();
  }

  private create(id: string): TagElement {
    const root = document.createElement('div');
    root.dataset.testid = 'remote-tag';
    root.dataset.player = id;
    root.style.cssText = TAG_STYLE;
    const name = document.createElement('span');
    name.dataset.part = 'name';
    name.style.cssText = NAME_STYLE;
    const range = document.createElement('span');
    range.dataset.part = 'range';
    range.style.cssText = RANGE_STYLE;
    root.append(name, range);
    this.element.append(root);
    return { root, name, range, shownName: '', shownRange: '' };
  }
}
