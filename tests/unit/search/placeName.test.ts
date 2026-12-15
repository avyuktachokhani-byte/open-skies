import { describe, expect, it } from 'vitest';
import { cityRadiusM, landmarkRadiusM, placeNameAt, type PlaceNameSources } from '../../../src/components/search/placeName';
import { layoutMarkers, LABEL_OFFSET_PX, type MarkerInput } from '../../../src/components/map/markerLayout';
import { toWorld, type MapView } from '../../../src/components/map/projection';
import type { GazetteerAirport, GazetteerCity } from '../../../src/data/gazetteer/types';
import { LANDMARKS, type Landmark } from '../../../src/data/landmarks';
import { PlaceIndex } from '../../../src/engine/world/places';
import { geodesicDirect } from '../../../src/lib/geo/geodesic';

function city(id: number, name: string, latDeg: number, lonDeg: number, population: number, rank: GazetteerCity['rank'] = 'town'): GazetteerCity {
  return { kind: 'city', id: `g${id}`, name, altNames: [], countryCode: 'FR', country: 'France', region: '', latDeg, lonDeg, population, rank };
}

function airport(icao: string, name: string, latDeg: number, lonDeg: number): GazetteerAirport {
  return { kind: 'airport', id: `a${icao}`, name, icao, iata: '', municipality: '', countryCode: 'FR', country: 'France', latDeg, lonDeg, size: 'large' };
}

const PARIS = city(1, 'Paris', 48.8534, 2.3488, 2_138_551, 'capital');
const ARRONDISSEMENT = city(2, 'Paris 07 Eiffel', 48.8566, 2.3122, 55_000, 'section');
const REIMS = city(3, 'Reims', 49.2583, 4.0317, 196_565, 'admin');
const VILLAGE = city(4, 'Tinyville', 48.95, 2.55, 6_000);
const CDG = airport('LFPG', 'Charles de Gaulle International Airport', 49.0097, 2.5479);
const EIFFEL = LANDMARKS.find((landmark) => landmark.id === 'eiffel-tower') as Landmark;
const GRAND_CANYON = LANDMARKS.find((landmark) => landmark.id === 'grand-canyon') as Landmark;

function sources(withGazetteer = true): PlaceNameSources {
  return {
    landmarks: LANDMARKS,
    landmarkRadiusM: (id) => (id === 'eiffel-tower' ? 330 : undefined),
    cities: withGazetteer ? new PlaceIndex([PARIS, ARRONDISSEMENT, REIMS, VILLAGE], 1) : null,
    airports: withGazetteer ? new PlaceIndex([CDG], 1) : null,
  };
}

describe('HUD place name', () => {
  it('names a landmark within its radius, before anything else', () => {
    const near = geodesicDirect(EIFFEL.latDeg, EIFFEL.lonDeg, 90, 1_500);
    expect(placeNameAt(sources(), near.latDeg, near.lonDeg, 'metric')).toMatchObject({ name: 'Eiffel Tower', detail: 'France', kind: 'landmark' });
    // Natural landmarks reach further than buildings.
    const canyon = geodesicDirect(GRAND_CANYON.latDeg, GRAND_CANYON.lonDeg, 0, 8_000);
    expect(placeNameAt(sources(false), canyon.latDeg, canyon.lonDeg, 'metric')?.name).toBe('Grand Canyon');
  });

  it('names an airport within 3 km, with its code', () => {
    const near = geodesicDirect(CDG.latDeg, CDG.lonDeg, 0, 2_000);
    expect(placeNameAt(sources(), near.latDeg, near.lonDeg, 'metric')).toMatchObject({
      name: 'Charles de Gaulle International Airport',
      detail: 'LFPG · France',
      kind: 'airport',
    });
  });

  it('over a city names the biggest city the aircraft is over, not a district of it', () => {
    const over = geodesicDirect(EIFFEL.latDeg, EIFFEL.lonDeg, 90, 2_600);
    expect(placeNameAt(sources(), over.latDeg, over.lonDeg, 'metric')).toMatchObject({ name: 'Paris', detail: 'France', kind: 'city' });
  });

  it('elsewhere names the nearest place with distance and direction in the player units', () => {
    const out = geodesicDirect(REIMS.latDeg, REIMS.lonDeg, 45, 30_000);
    expect(placeNameAt(sources(), out.latDeg, out.lonDeg, 'metric')).toMatchObject({ name: 'Reims', detail: '30.0 km NE · France', kind: 'near' });
    expect(placeNameAt(sources(), out.latDeg, out.lonDeg, 'aviation')?.detail).toBe('16.2 nm NE · France');
  });

  it('says nothing mid-ocean, without the gazetteer, or for a position that is not a number', () => {
    expect(placeNameAt(sources(), 0, -30, 'metric')).toBeNull();
    expect(placeNameAt(sources(false), 48.95, 2.55, 'metric')).toBeNull();
    expect(placeNameAt(sources(), Number.NaN, 2, 'metric')).toBeNull();
  });

  it('city and landmark radii', () => {
    expect(cityRadiusM(0)).toBe(2_000);
    expect(cityRadiusM(2_138_551)).toBeCloseTo(1_500 + 6 * Math.sqrt(2_138_551), 6);
    expect(cityRadiusM(40_000_000)).toBe(25_000);
    expect(landmarkRadiusM('structure', undefined)).toBe(2_000);
    expect(landmarkRadiusM('structure', 1_423.8)).toBeCloseTo(2_423.8, 6);
    expect(landmarkRadiusM('natural', 500)).toBe(10_000);
  });
});

describe('world map marker labels', () => {
  const view = (width = 800, height = 600): MapView => {
    const centre = toWorld(48.85, 2.35);
    return { cx: centre.x, cy: centre.y, scale: 256 * 2 ** 6, rotationRad: 0, width, height };
  };
  const measure = (text: string) => text.length * 7;
  const marker = (id: string, latDeg: number, lonDeg: number, priority = 1, label: string | undefined = id): MarkerInput => ({
    id,
    latDeg,
    lonDeg,
    label,
    priority,
    radiusPx: 9,
  });

  it('puts a label to the right of its marker when there is room', () => {
    const layout = layoutMarkers(view(), [marker('paris', 48.85, 2.35)], measure);
    const placed = layout.placements.get('paris');
    expect(placed).toMatchObject({ sx: 400, sy: 300, labelSide: 'right' });
    expect(layout.boxes.some((box) => box.x0 === 400 + LABEL_OFFSET_PX)).toBe(true);
  });

  it('moves a label to the left at the right edge, and drops markers far off the canvas', () => {
    const v = view();
    const east = marker('east-edge', 48.85, 2.35 + (380 / v.scale) * 360);
    const layout = layoutMarkers(v, [east, marker('far', 10, 60)], measure);
    expect(layout.placements.get('east-edge')?.labelSide).toBe('left');
    expect(layout.placements.has('far')).toBe(false);
  });

  it('never lets two labels overlap: the more important one keeps its label', () => {
    const a = marker('a-long-label-for-overlap', 48.85, 2.35, 1);
    const b = marker('b-long-label-for-overlap', 48.8505, 2.36, 2);
    const layout = layoutMarkers(view(), [a, b], measure);
    const sides = [layout.placements.get(a.id)?.labelSide, layout.placements.get(b.id)?.labelSide];
    expect(layout.placements.get(b.id)?.labelSide).not.toBeNull();
    const labelBoxes = layout.boxes.slice(2);
    for (let i = 0; i < labelBoxes.length; i++) {
      for (let j = i + 1; j < labelBoxes.length; j++) {
        const p = labelBoxes[i];
        const q = labelBoxes[j];
        expect(p.x0 < q.x1 && p.x1 > q.x0 && p.y0 < q.y1 && p.y1 > q.y0).toBe(false);
      }
    }
    expect(sides.filter((side) => side !== null).length).toBeGreaterThanOrEqual(1);
  });

  it('keeps labels out of reserved areas', () => {
    const layout = layoutMarkers(view(), [marker('paris', 48.85, 2.35)], measure, [
      { x0: 405, y0: 280, x1: 800, y1: 320 },
      { x0: 0, y0: 280, x1: 395, y1: 320 },
    ]);
    expect(layout.placements.get('paris')?.labelSide).toBeNull();
  });
});

describe('friends on the maps', () => {
  it('collects valid players from every registered source until it is removed', async () => {
    const { currentFriends, registerFriendsSource } = await import('../../../src/components/map/friends');
    const remove = registerFriendsSource(() => [
      { id: 'a', name: 'Amelia', latDeg: 48.9, lonDeg: 2.5, headingDeg: 270 },
      { id: 'b', name: 'Broken', latDeg: Number.NaN, lonDeg: 2, headingDeg: 0 },
      { id: 'c', name: 'Off the globe', latDeg: 95, lonDeg: 2, headingDeg: 0 },
    ]);
    const removeThrowing = registerFriendsSource(() => {
      throw new Error('room gone');
    });
    expect(currentFriends().map((friend) => friend.name)).toEqual(['Amelia']);
    remove();
    removeThrowing();
    expect(currentFriends()).toEqual([]);
  });
});
