import { describe, expect, it } from 'vitest';
import {
  formatRange,
  layoutTag,
  TAG_FADE_START_M,
  TAG_MAX_DISTANCE_M,
  TAG_OFFSCREEN_MARGIN_PX,
  TAG_SCALE_FAR_M,
  TAG_SCALE_MIN,
  TAG_SCALE_NEAR_M,
  type TagInput,
} from '@/engine/render/RemoteAircraftTags';
import { formatDistance } from '@/lib/units';

const VIEW = { viewportWidth: 1920, viewportHeight: 1080 };

function tag(overrides: Partial<TagInput>): ReturnType<typeof layoutTag> {
  return layoutTag({ screen: { x: 960, y: 400 }, inFront: true, cameraDistanceM: 200, ...VIEW, ...overrides });
}

describe('name tag layout', () => {
  it('sits on the projected point, full size and opaque when near', () => {
    expect(tag({})).toEqual({ visible: true, x: 960, y: 400, scale: 1, opacity: 1 });
    expect(tag({ cameraDistanceM: TAG_SCALE_NEAR_M }).scale).toBe(1);
  });

  it('shrinks with distance down to a readable minimum, never below it', () => {
    const middle = tag({ cameraDistanceM: (TAG_SCALE_NEAR_M + TAG_SCALE_FAR_M) / 2 });
    expect(middle.scale).toBeCloseTo((1 + TAG_SCALE_MIN) / 2, 6);
    expect(tag({ cameraDistanceM: TAG_SCALE_FAR_M }).scale).toBeCloseTo(TAG_SCALE_MIN, 6);
    expect(tag({ cameraDistanceM: 60_000 }).scale).toBeCloseTo(TAG_SCALE_MIN, 6);
  });

  it('fades out when very far and is hidden from the maximum distance on', () => {
    expect(tag({ cameraDistanceM: TAG_FADE_START_M }).opacity).toBe(1);
    expect(tag({ cameraDistanceM: (TAG_FADE_START_M + TAG_MAX_DISTANCE_M) / 2 }).opacity).toBeCloseTo(0.5, 6);
    expect(tag({ cameraDistanceM: TAG_MAX_DISTANCE_M }).visible).toBe(false);
  });

  it('is hidden behind the camera, when it cannot be projected, or off screen', () => {
    expect(tag({ inFront: false }).visible).toBe(false);
    expect(tag({ screen: null }).visible).toBe(false);
    expect(tag({ screen: { x: Number.NaN, y: 10 } }).visible).toBe(false);
    expect(tag({ cameraDistanceM: Number.POSITIVE_INFINITY }).visible).toBe(false);
    expect(tag({ screen: { x: -TAG_OFFSCREEN_MARGIN_PX - 1, y: 400 } }).visible).toBe(false);
    expect(tag({ screen: { x: 960, y: 1080 + TAG_OFFSCREEN_MARGIN_PX + 1 } }).visible).toBe(false);
    // Just over the edge still shows, so a tag does not blink at the border.
    expect(tag({ screen: { x: -TAG_OFFSCREEN_MARGIN_PX + 1, y: 400 } }).visible).toBe(true);
  });
});

describe('formatRange', () => {
  it('short ranges in metres or feet, rounded to 10', () => {
    expect(formatRange(0, 'metric')).toBe('0 m');
    expect(formatRange(654, 'metric')).toBe('650 m');
    expect(formatRange(199, 'aviation')).toBe('650 ft');
    expect(formatRange(650, 'aviation')).toBe('2,130 ft');
    expect(formatRange(650, 'imperial')).toBe('2,130 ft');
  });

  it('longer ranges in the distance unit of the chosen units', () => {
    expect(formatRange(1000, 'metric')).toBe(formatDistance(1000, 'metric'));
    expect(formatRange(926, 'aviation')).toBe(formatDistance(926, 'aviation'));
    expect(formatRange(925, 'aviation')).toMatch(/ ft$/);
    expect(formatRange(805, 'imperial')).toBe(formatDistance(805, 'imperial'));
    expect(formatRange(6300, 'aviation')).toBe('3.4 nm');
  });

  it('shows dashes for nonsense', () => {
    expect(formatRange(Number.NaN, 'metric')).toBe('--');
    expect(formatRange(-1, 'aviation')).toBe('--');
  });
});
