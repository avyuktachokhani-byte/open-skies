/**
 * Mont-Saint-Michel: the granite island in the bay with the Benedictine abbey on its summit and
 * the walled village on its south-east slope. The abbey church crowns the rock, its floor
 * 78.60 m above the sea: the Romanesque nave (four bays left, walls 17 m high, the classical
 * west front of 1780 on the west terrace), the transept, the crossing tower with the
 * neo-Gothic spire (40 m) and the gilded statue of Saint Michael (3.5 m), the sword 78.50 m
 * above the floor; the Flamboyant Gothic choir with its chevet of chapels and flying
 * buttresses. Round it, built against the rock down to the abbey entrance (50.30 m): La
 * Merveille on the north, three storeys and 40 m high (the cloister and the refectory on top,
 * buttresses down the north face), the abbatial lodgings, the Belle-Chaise and the Chatelet on
 * the south and east, the buildings under the west terrace. Below them the houses of the
 * village (OpenStreetMap footprints, slate roofs) and the ramparts with their towers along the
 * east and south shore, from the Tour du Nord to the Tour Gabriel, with the Tour Boucle bastion.
 *
 * The rock is the terrain, corrected (see `terrain`): the elevation data holds the island as a
 * smoothed mound 47 m high. The zones rebuild it from the island outline as a cone rising from
 * 6 m at the shore to a plateau at the level of the abbey entrance under the abbey buildings.
 * Every zone flattens, so the surface over the island does not depend on the data: the houses
 * and the ramparts are set on it with `groundMsl`, which evaluates the same zones.
 *
 * Model frame: +Z along the axis of the church toward the choir (bearing 70, east-north-east),
 * +X to the north-north-west (La Merveille), origin at the crossing on the floor of the church
 * (78.60 m above the sea).
 */
import { Model } from '../../lib/model';
import { box, ellipsoid, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { dressFacade, Frame, gableRoof, offsetRing, prism, ringArea, slabXY, spire, type XZ } from '../architecture';
import { beam, beamShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  granite: { color: '#a0988a', metallic: 0, roughness: 0.92 },
  slate: { color: '#4b5059', metallic: 0, roughness: 0.7 },
  lead: { color: '#62676e', metallic: 0.3, roughness: 0.55 },
  glass: { color: '#2a2c31', metallic: 0, roughness: 0.35 },
  gold: { color: '#d8a93c', metallic: 1, roughness: 0.3 },
  garth: { color: '#66784b', metallic: 0, roughness: 0.95 },
  pale: { color: '#b3aa98', metallic: 0, roughness: 0.9 },
  house: { color: '#a19888', metallic: 0, roughness: 0.92 },
  render: { color: '#b5ad9e', metallic: 0, roughness: 0.92 },
  roof: { color: '#51565e', metallic: 0, roughness: 0.75 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI_ABBEY = 'https://fr.wikipedia.org/wiki/Abbaye_du_Mont-Saint-Michel';
const WIKI_MONT = 'https://en.wikipedia.org/wiki/Mont-Saint-Michel';
const OSM = 'https://www.openstreetmap.org/#map=18/48.6359/-1.5113';

/** Floor of the church, cloister and refectory (y = 0); the abbey entrance. Metres above the sea. */
const FLOOR_MSL = 78.6;
const ENTRANCE_MSL = 50.3;
/** The plateau of rock under the abbey buildings, at the level of the entrance; their foundations. */
const Y_PLATEAU = ENTRANCE_MSL - FLOOR_MSL;
const Y_FOUND = Y_PLATEAU - 4;

/** Height above the sea -> model y. */
function y(msl: number): number {
  return msl - FLOOR_MSL;
}

// ---------------------------------------------------------------------------------------------
// Outlines (OpenStreetMap, model frame, simplified)

/** The island: the hole in the sea polygon (the shore, the ramparts on the east and south). */
const ISLAND: readonly XZ[] = [
  [111, -28], [104, -37], [104, -41], [100, -48], [88, -56], [89, -60], [87, -65], [87, -82], [91, -91], [100, -95],
  [97, -102], [82, -96], [77, -99], [70, -111], [64, -111], [64, -114], [55, -114], [52, -112], [50, -119], [33, -123],
  [5, -119], [-4, -112], [-10, -122], [-15, -124], [-20, -122], [-25, -114], [-22, -106], [-26, -107], [-39, -102], [-46, -105],
  [-59, -99], [-70, -91], [-75, -93], [-77, -91], [-77, -86], [-90, -74], [-84, -64], [-103, -42], [-118, -13], [-123, -17],
  [-128, 14], [-132, 15], [-134, 18], [-132, 21], [-128, 22], [-128, 28], [-132, 34], [-129, 37], [-127, 66], [-123, 83],
  [-128, 87], [-128, 94], [-122, 97], [-115, 94], [-97, 114], [-77, 125], [-80, 132], [-76, 137], [-70, 137], [-65, 131],
  [-34, 142], [-30, 147], [-15, 146], [-10, 156], [2, 160], [7, 147], [3, 137], [17, 127], [20, 131], [26, 132],
  [36, 127], [44, 128], [48, 125], [55, 127], [74, 115], [82, 103], [86, 85], [95, 62], [101, 53], [100, 22],
  [105, 14], [112, -11],
];

/** The plateau under the abbey buildings (their footprints with a margin of 3 to 5 m). */
const SUMMIT: readonly XZ[] = [
  [-8, -68], [12, -67], [26, -57], [27, -36], [33, -26], [50, -19], [50, -6], [45, 22], [36, 62], [16, 66],
  [-6, 68], [-20, 62], [-29, 41], [-39, 24], [-38, -10], [-30, -18], [-32, -37], [-19, -60],
];

/** The abbey building around the church (crypts and chevet). */
const ABBEY: readonly XZ[] = [
  [12.1, 17.6], [13.4, 18.5], [13.3, 20.2], [12.0, 22.6], [13.5, 24.0], [12.3, 27.4], [11.6, 29.2], [9.5, 33.9], [10.1, 35.8], [8.8, 37.0],
  [8.6, 38.7], [6.5, 38.7], [5.6, 40.1], [3.4, 39.3], [3.2, 40.9], [1.7, 41.6], [1.2, 44.0], [0.0, 42.7], [-1.2, 43.9], [-2.6, 41.8],
  [-4.1, 42.5], [-3.5, 41.0], [-3.4, 39.4], [-4.6, 38.1], [-6.5, 38.6], [-9.2, 38.1], [-10.8, 37.9], [-10.4, 35.5], [-12.8, 34.2], [-14.4, 34.1],
  [-13.2, 32.8], [-15.5, 32.4], [-15.0, 30.9], [-15.5, 29.0], [-14.8, 24.7], [-16.4, 24.5], [-16.2, 22.9], [-14.9, 20.4], [-17.2, 19.6], [-14.8, 18.8],
  [-16.4, 18.6], [-17.8, 16.8], [-21.2, 16.9], [-22.1, 13.6], [-21.0, 10.6], [-22.3, 8.5], [-21.1, 5.1], [-22.1, 2.2], [-19.3, 2.4], [-12.6, 3.6],
  [-8.5, 3.8], [-8.3, -20.9], [-5.8, -20.9], [-3.7, -20.9], [0.1, -20.8], [1.7, -20.7], [3.3, -20.5], [6.7, -20.5], [8.3, -20.4], [10.1, -20.6],
  [9.4, 1.9], [19.4, 2.2], [19.1, 12.2], [13.3, 12.2],
];
/** The west terrace (where the three west bays of the nave stood), at the level of the floor. */
const TERRACE: readonly XZ[] = [[9.4, -54.5], [21.2, -54.8], [21.2, -29.1], [-7.4, -29.0], [-7.7, -56.0], [-5.0, -63.5], [8.0, -63.4]];
/** Lower buildings south-west of the church, the court of the Grand Degre between the church and the lodgings. */
const SOUTH_WEST: readonly XZ[] = [[-7.8, -38.4], [-13.8, -38.1], [-20.9, -32.3], [-27.2, -35.8], [-15.5, -55.1], [-14.6, -54.4], [-13.5, -61.9], [-7.9, -61.2]];
const SOUTH_WEST_2: readonly XZ[] = [[-11.8, -33.1], [-11.3, -19.5], [-23.8, -19.8], [-22.8, -23.7], [-18.7, -23.4], [-19.7, -32.2]];
const COURT: readonly XZ[] = [[-10.4, -19.6], [-24.0, -19.6], [-26.5, 10.6], [-20.1, 32.4], [-12.9, 33.4], [-10.4, 30.0]];
const COURT_HOUSE_A: readonly XZ[] = [[-13.7, -14.1], [-14.1, -8.3], [-18.7, -8.3], [-18.7, -14.2]];
const COURT_HOUSE_B: readonly XZ[] = [[-14.8, -5.2], [-15.2, 0.5], [-20.5, 1.1], [-19.4, -6.5], [-18.9, -5.4]];
/** The abbatial lodgings along the south side (the notches are their buttress towers). */
const LODGINGS: readonly XZ[] = [
  [-27.0, -6.3], [-24.7, -5.8], [-26.9, 10.6], [-20.1, 32.4], [-25.1, 36.9], [-26.3, 35.6], [-31.3, 37.6], [-35.8, 22.5], [-34.8, 23.3], [-31.4, 22.0],
  [-33.3, 8.7], [-34.8, 8.1], [-33.4, 7.8], [-33.6, 4.8], [-32.1, 4.1], [-32.1, 2.0], [-33.8, 0.9], [-32.5, -6.2], [-33.8, -6.2], [-33.7, -7.5],
  [-32.2, -6.9], [-32.1, -8.5], [-31.0, -8.1], [-31.4, -7.0],
];
const BELLE_CHAISE: readonly XZ[] = [[-18.5, 34.7], [-10.1, 44.1], [-12.3, 51.2], [-25.1, 36.9], [-20.5, 33.5]];
const BELLE_ANNEX: readonly XZ[] = [[-15.0, 48.2], [-12.1, 51.8], [-16.2, 57.4], [-20.8, 52.8], [-18.8, 50.6]];
/** The Chatelet, the gatehouse at the head of the Grand Degre, and the small building east of it. */
const CHATELET: readonly XZ[] = [[-8.2, 38.9], [-4.6, 38.1], [1.9, 44.6], [-1.8, 55.9], [-5.1, 60.2], [-4.6, 62.4], [-16.2, 57.4], [-12.1, 51.8]];
const EAST_HOUSE: readonly XZ[] = [[6.5, 57.2], [5.4, 64.8], [-4.6, 62.4], [-3.5, 60.4], [-1.5, 60.7], [-0.7, 56.3], [-1.7, 55.5]];
/** Buildings between the north aisle and the cloister, and north of the west end of the nave. */
const NORTH_WEST: readonly XZ[] = [[10.4, -6.2], [10.4, -21.0], [21.1, -22.0], [28.4, -21.5], [29.9, -10.4], [25.3, -14.2], [21.1, -15.3], [20.5, -6.2]];
const NORTH_WEST_2: readonly XZ[] = [[9.8, -29.1], [19.0, -29.1], [18.9, -17.3], [9.7, -17.3]];

/** La Merveille, west block (cellar, Knights' Hall, cloister), with its north-west corner. */
const MERVEILLE_WEST: readonly XZ[] = [
  [41.8, -15.7], [46.7, -15.2], [45.6, -7.6], [43.6, -7.9], [39.6, 18.0], [19.0, 14.7], [21.1, -15.3], [25.3, -14.2], [29.9, -10.4], [39.7, -11.0],
  [39.7, -13.1], [42.2, -13.1],
];
/** The cloister: its outer walls and its garth. */
const CLOISTER_OUT: readonly XZ[] = [[41.1, -10.1], [43.6, -7.9], [39.6, 18.0], [19.0, 14.7], [21.1, -15.3], [25.3, -14.2], [29.9, -10.4], [39.7, -11.0]];
const CLOISTER_IN: readonly XZ[] = [[40.2, -6.6], [25.3, -9.5], [21.5, 11.4], [36.0, 14.1]];
/** Inner faces of the outer walls at the corners of the garth (same order as CLOISTER_IN). */
const CLOISTER_EAVES: readonly XZ[] = [[42.0, -9.2], [21.3, -14.4], [19.9, 13.9], [38.9, 17.0]];
/** La Merveille, east block (almonry, Guests' Hall, refectory) and the rooms south of it. */
const MERVEILLE_EAST: readonly XZ[] = [
  [16.2, 16.6], [19.0, 14.7], [39.6, 18.0], [40.2, 21.1], [37.5, 20.6], [31.5, 56.7], [32.7, 57.9], [30.9, 58.1], [30.7, 59.8], [29.1, 59.6],
  [29.4, 57.6], [25.1, 56.9], [24.5, 58.3], [23.5, 56.7], [19.0, 56.3], [18.5, 59.9], [16.7, 61.4], [14.7, 61.1], [13.2, 59.7], [13.7, 56.9],
  [15.4, 55.9], [17.5, 55.8], [15.1, 55.3], [15.6, 48.4], [10.9, 47.5], [12.8, 36.4], [13.8, 32.6], [14.4, 27.3], [15.3, 22.6],
];
/** The north faces of La Merveille (the wall lines between the buttresses). */
const NORTH_FACE_WEST: readonly [XZ, XZ] = [[43.6, -7.9], [39.6, 18.0]];
const NORTH_FACE_EAST: readonly [XZ, XZ] = [[37.5, 20.6], [31.5, 56.7]];
/** Width of the refectory, inward from the north face of the east block. */
const REFECTORY_W = 13.5;

/** The church (OpenStreetMap parts): nave and aisles, transept, choir, chevet. */
const NAVE_X = 5.2;
const AISLE_X = 10.4;
const FRONT_Z = -29.2;
const NAVE_Z0 = -27.2;
const CROSS_Z = 6.2;
const TRANS_N = 19.0;
const TRANS_S = -19.9;
const CHOIR_X = 4.7;
const APSE_Z = 16.4;
const CHOIR_TOP = 28;
const CHEVET: readonly XZ[] = [[-14.8, 6.2], [14.2, 6.2], [14.2, 22.2], [10.0, 29.1], [3.6, 33.0], [-3.9, 32.8], [-10.9, 29.0], [-14.4, 22.3]];
/** Crossing tower, the octagonal stage and the spire, the statue. */
const TOWER_X = 5.8;
const TOWER_Z = 6.0;
const TOWER_TOP = 35;
const LANTERN_R = 4.3;
const SPIRE_BASE = 44;
const SPIRE_TIP = 75;
const SWORD_TIP = 78.5;

/** Towers of the ramparts (OpenStreetMap outlines; radius from the area) and the Tour Boucle bastion. */
const TOWERS: readonly { x: number; z: number; r: number; turret?: true }[] = [
  { x: 54.5, z: 107.8, r: 5.75 },
  { x: -73.9, z: 132.7, r: 6.9 },
  { x: -122.1, z: 91.4, r: 7.2 },
  { x: -131.1, z: 18.2, r: 3.3 },
  { x: -15.8, z: -114.9, r: 9.25, turret: true },
];
const BASTION: readonly XZ[] = [[3, 137], [7, 147], [2, 160], [-10, 156], [-15, 146]];
/** The line of the ramparts: from the Tour du Nord round the east and south shore to the Tour Gabriel. */
const RAMPART_LINE: readonly XZ[] = [[54.5, 107.8], ...ISLAND.slice(26, 74).reverse(), [-15.8, -114.9]];

/**
 * Houses of the village and the island (OpenStreetMap footprints, model frame): the OSM height
 * (5 where none is tagged), then the outline as x, z pairs.
 */
const HOUSES: readonly (readonly number[])[] = [
  [5, 101.9, -7.8, 105.3, -9, 106.7, -6, 103.7, -4.6],
  [5, -120.2, -9.5, -112.7, -3.8, -120.6, 7.6, -123, 7.2],
  [5, -109, -1.2, -105.7, 1.3, -105.4, 0.5, -103.1, 1, -101.8, -1.5, -98.8, -0.4, -100.5, 3.2, -101.9, 9.4, -101.5, 11.6, -102.6, 11.2, -103.4, 16.8, -119.1, 16.2],
  [5, -127.5, 27.8, -125.9, 28, -125.5, 34.9, -126.4, 36.2, -128.7, 36.7, -131.1, 35.3, -131.8, 32.6, -130.7, 29.6],
  [5, -91, 18.4, -90.7, 23.5, -92, 23.5, -92.7, 39.2, -99.8, 39.2, -99.5, 18.7],
  [5, -60.3, 6.8, -53.3, 6, -53.4, 14.4, -55.7, 14.8, -55.4, 17.5, -53.3, 17.4, -52.4, 20.7, -54.7, 22.4, -54.5, 23.2, -59.4, 24, -61.7, 7.2],
  [5, -102.6, -23.3, -100.4, -23.7, -99.8, -9.2, -101.9, -9.1],
  [5, -78.5, -68.8, -75.7, -64, -79.4, -61.9, -81.8, -66.6],
  [5, -38.6, -101.4, -37.7, -98.1, -38.8, -97.2, -44.9, -99, -46.5, -97.9, -45.8, -96.4, -59.8, -88.1, -54.3, -77.7, -54, -76.3, -54.5, -74.8, -56.8, -73.1, -59.6, -73.7, -65.6, -70.8, -72.6, -81.8, -75.4, -87.8, -76.9, -85.9, -77.6, -87.4, -77.6, -89.9, -76.7, -91.3, -74.9, -92.7, -72.4, -92.6, -70.2, -90.6, -58.6, -99.4, -46.2, -104.6, -38.7, -102.2],
  [5, -16.4, -116, -13.6, -115.8, -12.4, -114.5, -12.6, -111.7, -14.4, -110.2, -16.3, -110.5, -17.9, -112, -18.5, -113.8],
  [5, -19.4, -103.2, -20.6, -105.8, -21.9, -105.8, -24.2, -112.1, -24.2, -116.7, -23.3, -119, -20.1, -122, -17.6, -123.2, -15, -123.5, -11.5, -122.7, -8.6, -120.3, -6.8, -117.2, -6.3, -114, -7.1, -110.5, -9.7, -106.9],
  [5, -19.1, -106.5, -13.5, -107, -10.8, -108.5, -10, -107.4, -8.8, -108.2, -9.7, -109.4, -7.9, -110.8, -7.2, -114.8, -8.1, -118.1, -10.4, -121, -13.8, -122.2, -17.6, -121.9, -20.5, -120.9, -22.4, -118.2, -23.5, -114, -23.3, -112.2, -21.8, -108.3],
  [5, -47.1, -86, -44.5, -80.4, -46, -79.7, -45.7, -78.3, -49.7, -76.4, -52.2, -83.6],
  [5, 35, -76.3, 38.5, -72.1, 36.4, -69.9, 32.8, -73.7],
  [5, 95.1, -99.8, 97.1, -94.9, 90.2, -92, 88.2, -96.9],
  [5, 9.7, 80.7, -0.6, 80.3, -0.1, 72.9, 20.5, 74.1, 20.5, 77.5, 9.9, 76.6],
  [5, 19.2, 112.3, 18.2, 109.1, 24.7, 105.1, 27.4, 108.2, 26.8, 115.5, 24.4, 117.6, 23.9, 115.3, 20.3, 116.1],
  [5, -1.1, 115.1, 5.4, 114.5, 5.6, 125.5, -0.8, 125.7],
  [5, 5.4, 114.5, 11.9, 113.9, 12.9, 124.8, 7.3, 125.3, 7.6, 127.9, 5.5, 128],
  [5, -8, 116.8, -8.5, 125, -17, 121.9, -16.8, 116.5],
  [5, -8, 116.8, -8, 115.5, -1.1, 115.1, -0.8, 125.7, -8.5, 125],
  [5, -26.4, 117.6, -18.7, 119.6, -22.3, 141, -32.8, 139.7],
  [5, -12.4, 78.1, -12.4, 72.2, -0.1, 72.9, -0.6, 79.1],
  [5, -20.8, 79.3, -13.2, 82.5, -14.9, 87.3, -23, 84],
  [5, -33.1, 77.3, -32.8, 78.7, -34.2, 80.3, -34, 83.3, -39.7, 83.8, -39.8, 74.9, -36.8, 70.1, -31.3, 74.6],
  [5, -32.3, 73.8, -31.1, 73, -26.9, 66.1, -24.6, 67.8, -13.7, 73.5, -14.4, 79.9, -21.6, 76.9, -23.8, 81.6, -26.4, 80.6, -27.4, 82.4, -29.9, 82.3, -28.8, 79.3, -33.5, 77.2, -31.3, 74.6],
  [5, -52.4, 66.9, -48.4, 69.7, -53.2, 75.9, -56.4, 69.7],
  [5, -61, 67.6, -59.3, 70.8, -55.6, 74.6, -61.4, 80.1, -65.8, 76, -62.1, 72.7, -64.7, 69.6],
  [5, -56, 75.7, -52.2, 80.1, -56.6, 84.3, -61, 80.2],
  [5, -56.4, 69.7, -59.7, 63.9, -56.4, 61.7, -52.4, 66.9],
  [5, -59.2, 85.5, -57.4, 87.4, -60.9, 92.5, -63.4, 90.3],
  [5, -67.5, 92.2, -63.3, 95.8, -70.6, 104.1, -75.8, 101.3],
  [5, -71.9, 89.3, -80.5, 98, -85.1, 94.6, -77.8, 87.2, -82.2, 83, -78.1, 81.1],
  [5, -71.9, 89.3, -67.5, 92.2, -75.8, 101.3, -80.5, 98],
  [5, -63.3, 95.8, -61.8, 93.8, -59, 95.3, -64.8, 106.6, -70.6, 104.1],
  [5, -59.1, 95.6, -55, 98.4, -58.9, 107.9, -64.8, 106.6],
  [5, -55, 98.4, -50.7, 100.4, -54.4, 109.2, -58.9, 107.9],
  [5, -48.9, 110.3, -46.8, 102.2, -37.2, 105.7, -35.5, 106.8, -33.8, 111.6, -34.4, 113.1],
  [5, -46.8, 102.2, -48.9, 110.3, -54.4, 109.2, -50.7, 100.4],
  [5, -38.5, 116.2, -38.1, 115.1, -26.4, 117.6, -32.8, 139.7, -48, 134.2, -43.5, 123.2, -41.7, 123.9],
  [5, -48, 134.2, -53.5, 132.2, -52, 128.1, -48.3, 129.4, -47.4, 126.8, -45.5, 127.5],
  [5, -45.1, 126.4, -52.5, 123.7, -52, 122.2, -54.6, 121.3, -51.6, 111.8, -38.5, 116.2, -41.7, 123.9, -43.5, 123.2],
  [5, -64.5, 129, -67.1, 134.8, -70.1, 137.5, -72.4, 137.9, -75.7, 136.7, -78.8, 134.8, -80.3, 132.1, -79.5, 128.6, -76.6, 122.9],
  [5, -51.6, 111.8, -54.6, 121.3, -60.5, 119.1, -57.2, 111.1],
  [5, -62.5, 110.8, -61.9, 110.2, -57.2, 111.1, -62.5, 123.4, -57.4, 125.7, -59, 131, -64.5, 129, -70.2, 126.1],
  [5, -79.5, 102.1, -73.2, 105.6, -74.4, 107.7, -70.6, 110, -74.5, 116.1, -79.3, 113.1, -80.6, 114.3, -86.4, 109.7],
  [5, -74.5, 116.1, -78.4, 122.3, -84.7, 118.7, -79.3, 113.1],
  [5, -70.2, 126.1, -72.6, 124.8, -72.6, 123.5, -76.4, 121.3, -67.6, 108.5, -62.5, 110.8],
  [5, -21, 132.7, -16.3, 133.5, -16.6, 135.5, -13.5, 136.2, -15, 141.6, -22.3, 141],
  [5, -15, 128.9, -16.3, 133.5, -21, 132.7, -19.4, 124.8, -14.4, 126.2],
  [5, -23.1, 145.4, -26.5, 147.9, -30.8, 147.2, -32.6, 146.1, -33.7, 143.6, -33.8, 141.5, -33.5, 139.5, -22.7, 140.9],
  [5, -8.6, 127.5, -9.7, 130.5, -15, 128.9, -14.4, 126.2],
  [5, -2.1, 128.2, -3, 131.6, -9.7, 130.5, -8.6, 127.5],
  [5, -2.9, 138.4, 1.4, 148.4, -0.1, 152.5, -2.6, 153.7, -6.9, 151.7, -9.8, 143.5],
  [5, 3.4, 137.3, 6.8, 147.4, 1.8, 159.9, -10.4, 155.5, -14.9, 145.8, -15.1, 141.9, -9.5, 142.7, 1.4, 134.5],
  [5, -84.4, 98.2, -79.5, 102.1, -82.8, 105.5, -84, 104.2, -87.6, 108.4, -80.6, 114.3, -84.2, 118.5, -95.8, 111.3],
  [5, -107.6, 91.9, -109.5, 89.9, -111.6, 92.5, -115, 87.9, -107.2, 80.2, -101.2, 85.8],
  [5, -115, 93.8, -116.5, 95.4, -119.1, 96.9, -122.5, 97, -125.1, 96, -127, 94.5, -128.2, 91.9, -128.4, 88.9, -127.3, 86, -124.7, 83.5, -119.4, 81.7, -112.6, 91.7],
  [5, -119.4, 85, -123.5, 88.2, -124.4, 89.5, -124.6, 91.2, -122.8, 93.1, -120.6, 93, -116.1, 89.6],
  [5, -122, 70.2, -116.4, 69.7, -114.7, 72, -122.6, 75.5, -123.8, 70.4],
  [5, -114.3, 64.2, -119, 57.4, -110.9, 55.8, -111.5, 50.5, -110.1, 50.2, -108.9, 51.4, -98.5, 49.3, -95.9, 50.3, -94.5, 51.2, -92.4, 57, -102, 59, -103.3, 58.1, -105.2, 58.7, -105.9, 60.5],
  [5, -106.2, 75.1, -110.7, 69.3, -95.1, 61.9, -92.1, 67.6],
  [5, -112.4, 85.5, -119.5, 76.2, -113.9, 73.2, -107.2, 80.2],
  [5, -97.6, 88.4, -107.7, 99, -110.7, 95.8, -109.6, 94.9, -100.6, 85.2],
  [5, -97.6, 88.4, -93.1, 91.2, -104.4, 102.7, -107.7, 99],
  [5, -93.1, 91.2, -88.6, 95, -97.4, 104, -95, 106.6, -98, 109.2, -104.4, 102.7],
  [5, -88.6, 95, -84.4, 98.2, -90.7, 105.2, -92, 104.3, -89.7, 101.3, -92.6, 99],
  [5, -77.8, 87.2, -85.1, 94.6, -89.5, 90.5, -82.2, 83],
  [5, -88.5, 76.1, -87.5, 76.9, -96.1, 85.5, -99, 83.2],
  [5, -87.5, 76.9, -81.1, 81.3, -90.1, 89.8, -96.1, 85.5],
  [5, -93.2, 75.2, -91.7, 77.9, -99, 83.2, -101.5, 80.6],
  [5, -92.6, 74.6, -101.5, 80.6, -106.2, 75.1, -95.9, 70],
  [5, -91.1, 67.2, -89.9, 73.1, -92.6, 74.6, -95.9, 70],
  [5, -91.7, 60.6, -89.4, 66.1, -92.1, 67.6, -95.1, 61.9],
  [5, -76.9, 73.2, -68.7, 84.1, -71.9, 87.2, -80.5, 76.1],
  [5, -76.8, 69.4, -79.1, 72.4, -84.9, 67.3, -80.6, 65.9],
  [5, -67.3, 58.2, -60.6, 64, -69.2, 72.6, -79.5, 63, -73.9, 59.1, -70.7, 62],
  [5, -79.9, 46.8, -74.5, 59.7, -79.8, 63.7, -86.7, 49.4],
  [5, -111.4, 48, -110.9, 55.8, -119, 57.4, -119.3, 48.9],
  [5, -126, 29.2, -125.5, 34.9, -124.3, 38.7, -125.7, 39, -126.7, 38.2, -126.4, 36.2, -128.5, 35, -128.9, 30.3],
  [5, -127.3, 29.6, -128.9, 30.3, -128.5, 35, -127.9, 35.7, -128.7, 36.7, -131.1, 35.3, -131.5, 31.8, -130.7, 29.6, -129.1, 28.5, -127.5, 27.8],
  [5, -123.4, 54.6, -119, 54.1, -119, 57.4, -122.9, 57.7],
  [5, 20.3, 116.1, 21.2, 119.4, 17.1, 122.5, 16.6, 119.4, 12.4, 120.4, 11.9, 113.9, 19.2, 112.3],
  [5, 24.7, 105.1, 30.5, 104.3, 30.4, 103.4, 44.5, 98, 46.2, 108.3, 27, 113.9, 27.4, 108.2],
  [5, 59.1, 110.9, 57.6, 112.9, 55.4, 114.2, 51.7, 114.1, 48, 111.5, 47.1, 107, 52, 105, 51.6, 102.7, 54.2, 102.4, 55.7, 102.9, 57.4, 104, 58.9, 105.8, 59.6, 108.5],
  [5, -108.4, -31.7, -103.3, -29.4, -104, -27.6, -104.1, -25.1, -105.2, -25.5, -105.7, -24, -111.3, -26],
  [5, -16.8, 95.9, -17.6, 98.1, -11.5, 100.8, -12.2, 101.8, -13.7, 101.2, -14.3, 102.7, -12.8, 103.2, -13.9, 106.2, -15.7, 105.5, -16.7, 108.1, -18.4, 107.1, -19.6, 110.4, -20.7, 110, -22.1, 113.8, -25.4, 113.8, -26.8, 115.4, -30.7, 114.4, -33.3, 106.7, -31.4, 101.5, -34.6, 99.9, -33, 95.5, -29.1, 97.3, -31.3, 95.3, -30.1, 93.2, -27.6, 94.5, -26.7, 93.1, -25, 94.2, -24, 91.6],
  [8, -117.8, 36.8, -110.7, 35.6, -111, 40.1, -107.4, 40.6, -107.5, 43.1, -111.6, 42.9, -112, 46.1, -118.8, 46.6],
  [8, -122.5, 16.2, -122.4, 17.1, -123.2, 17.2, -123.7, 22.9, -122.8, 22.8, -122.8, 24.1, -126, 23.7, -125.8, 16.2],
  [8, -120.2, 17, -117, 16.1, -116.9, 22.9, -117.3, 24, -119.4, 24, -119.5, 23.1, -119, 17],
  [11, -105, 18.8, -106, 34.4, -117.8, 36.8, -117.8, 24.2, -117.4, 23.1, -116.9, 18.2],
  [11, -125.6, 18, -125.8, 16.2, -117, 16.1, -116.9, 22.9, -117.3, 24, -126, 23.7],
  [11, -120, 16.3, -119, 17, -119, 22.9, -119.4, 24, -122.8, 24.1, -122.8, 22.8, -123.7, 22.9, -123.2, 17.2, -122.4, 17.1, -122.5, 16.2],
  [11, -117, 16.1, -117, 20.7, -125.8, 20.9, -125.8, 16.2],
  [11, -126, 23.7, -125.8, 20.9, -117, 20.7, -117.3, 24],
  [15, -96.1, 62.4, -110.7, 69.3, -114.3, 64.2, -105.9, 60.5, -105.3, 59, -103.5, 58.5, -101.9, 59.9, -97.2, 58.6],
];

// ---------------------------------------------------------------------------------------------
// Terrain

interface Zone {
  ring: readonly XZ[];
  msl: number;
  blend: number;
}

/** The cone of the rock: the island outline scaled about the crossing, and its height there. */
const CONE: readonly (readonly [number, number])[] = [
  [1, 6],
  [0.92, 12],
  [0.84, 19],
  [0.76, 26],
  [0.68, 32],
  [0.6, 38],
  [0.52, 43],
  [0.44, 47],
];

const ZONES: readonly Zone[] = [
  ...CONE.map(([s, msl], i): Zone => ({ ring: ISLAND.map(([x, z]): XZ => [x * s, z * s]), msl, blend: i === 0 ? 5 : 20 })),
  { ring: SUMMIT, msl: ENTRANCE_MSL, blend: 14 },
];

function inRing(ring: readonly XZ[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < xi + ((z - zi) * (xj - xi)) / (zj - zi)) inside = !inside;
  }
  return inside;
}

function distanceToRing(ring: readonly XZ[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 0 ? Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / len2, 0), 1) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}

/**
 * Height of the corrected terrain above the sea at (x, z) on the island: the zones applied in
 * order as the terrain store applies them (src/engine/world/terrain/overrides.ts: weight 1
 * inside, smoothstep over the blend outside). Off the island it gives the sea (0).
 */
function groundMsl(x: number, z: number): number {
  let h = 0;
  for (const zone of ZONES) {
    let w = 1;
    if (!inRing(zone.ring, x, z)) {
      const d = distanceToRing(zone.ring, x, z);
      const t = d >= zone.blend ? 0 : 1 - d / zone.blend;
      w = t * t * (3 - 2 * t);
    }
    if (w > 0) h += (zone.msl - h) * w;
  }
  return h;
}

// ---------------------------------------------------------------------------------------------
// Helpers

function put(parts: Parts, mat: Mat, s: Soup): void {
  const cur = parts[mat];
  if (cur) cur.append(s);
  else parts[mat] = s;
}

function mats(parts: Parts): Map<string, Soup> {
  return new Map(Object.entries(parts).filter((e): e is [string, Soup] => e[1] !== undefined));
}

function centroid(ring: readonly XZ[]): XZ {
  let x = 0;
  let z = 0;
  for (const p of ring) {
    x += p[0] / ring.length;
    z += p[1] / ring.length;
  }
  return [x, z];
}

/** Convex hull (monotone chain), counter-clockwise in the (x, z) plane. */
function hull(points: readonly XZ[]): XZ[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: XZ, a: XZ, b: XZ): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: XZ[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: XZ[] = [];
  for (let i = pts.length - 1; i >= 0; i -= 1) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function prismShape(ring: readonly XZ[], bottom: number, top: number): CollisionShape {
  return { kind: 'prism', outline: hull(ring), bottom, top };
}

/** Outward horizontal normal of edge p -> q of a ring with the given shoelace sign (as dressFacade). */
function outward(p: XZ, q: XZ, ccw: boolean): XZ {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const ux = (q[0] - p[0]) / len;
  const uz = (q[1] - p[1]) / len;
  return ccw ? [uz, -ux] : [-uz, ux];
}

/** Dark window panes on the wall p -> q (outward normal n): `bays` per row, `frac` of a bay wide. */
function windowsOnWall(p: XZ, q: XZ, n: XZ, rows: readonly (readonly [number, number])[], bays: number, frac: number): Soup {
  const s = new Soup();
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const u: XZ = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
  const step = len / bays;
  const at = (t: number, yy: number): V3 => [p[0] + u[0] * t + n[0] * 0.06, yy, p[1] + u[1] * t + n[1] * 0.06];
  for (const [y0, y1] of rows) {
    for (let k = 0; k < bays; k += 1) {
      const m = (k + 0.5) * step;
      const w = (step * frac) / 2;
      s.append(new Soup().quad(at(m - w, y0), at(m + w, y0), at(m + w, y1), at(m - w, y1)).orientToward([n[0], 0, n[1]]));
    }
  }
  return s;
}

/** Windows on every edge of a ring at least `minEdge` long, about one per `bay` metres. */
function windowsOnRing(ring: readonly XZ[], rows: readonly (readonly [number, number])[], bay: number, frac: number, minEdge = 3): Soup {
  const s = new Soup();
  const ccw = ringArea(ring) > 0;
  for (let i = 0; i < ring.length; i += 1) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < minEdge || rows.length === 0) continue;
    s.append(windowsOnWall(p, q, outward(p, q, ccw), rows, Math.max(1, Math.round(len / bay)), frac));
  }
  return s;
}

/** Rows of windows of the abbey buildings, one storey every 7 m from the plateau, up to `top`. */
function abbeyRows(top: number): [number, number][] {
  const rows: [number, number][] = [];
  for (let y0 = Y_PLATEAU + 3.2; y0 + 2.6 < top - 0.8; y0 += 7) rows.push([y0, y0 + 2.6]);
  return rows;
}

/** A closed slab under the sloping quad a, b, c, d (a roof plane), `t` thick. */
function quadSlab(a: V3, b: V3, c: V3, d: V3, t: number): Soup {
  const lo = (p: V3): V3 => [p[0], p[1] - t, p[2]];
  const top = [a, b, c, d];
  const bot = top.map(lo);
  const s = new Soup().quad(a, b, c, d).quad(bot[3], bot[2], bot[1], bot[0]);
  for (let i = 0; i < 4; i += 1) {
    const j = (i + 1) % 4;
    s.quad(top[j], top[i], bot[i], bot[j]);
  }
  return s.orientOutward();
}

/** A wall segment with a sloping top: outer face on p -> q, `thick` inward (normal n out), tops yp, yq. */
function wallSegment(p: XZ, q: XZ, n: XZ, thick: number, bottom: number, yp: number, yq: number): Soup {
  const o = (r: XZ, d: number, yy: number): V3 => [r[0] - n[0] * d, yy, r[1] - n[1] * d];
  const po = o(p, 0, bottom);
  const qo = o(q, 0, bottom);
  const qi = o(q, thick, bottom);
  const pi = o(p, thick, bottom);
  const pot = o(p, 0, yp);
  const qot = o(q, 0, yq);
  const qit = o(q, thick, yq);
  const pit = o(p, thick, yp);
  const s = new Soup()
    .quad(po, qo, qot, pot)
    .quad(qi, pi, pit, qit)
    .quad(pot, qot, qit, pit)
    .quad(pi, qi, qo, po)
    .quad(pi, po, pot, pit)
    .quad(qo, qi, qit, qot);
  return s.orientOutward();
}

/** Merlons along the outer edge of a wall top from p to q (normal n out), the top rising from yp to yq. */
function merlons(p: XZ, q: XZ, n: XZ, yp: number, yq: number, spacing = 2.6): Soup {
  const s = new Soup();
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const u: XZ = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
  const count = Math.floor(len / spacing);
  for (let k = 0; k < count; k += 1) {
    const t = (k + 0.5) * (len / count);
    const yy = yp + ((yq - yp) * t) / len + 0.5;
    const c: XZ = [p[0] + u[0] * t - n[0] * 0.3, p[1] + u[1] * t - n[1] * 0.3];
    s.append(beam([c[0] - u[0] * 0.6, yy, c[1] - u[1] * 0.6], [c[0] + u[0] * 0.6, yy, c[1] + u[1] * 0.6], 0.6, 1.1));
  }
  return s;
}

// ---------------------------------------------------------------------------------------------
// The church

interface ChurchParts {
  body: Parts;
  nave: Parts;
  tower: Parts;
  fleche: Parts;
  statue: Parts;
}

function apsePoints(r: number): XZ[] {
  return [36, 72, 108, 144].map((deg): XZ => [r * Math.cos((deg * Math.PI) / 180), APSE_Z + r * Math.sin((deg * Math.PI) / 180)]);
}

function church(shapes: CollisionShape[]): ChurchParts {
  const body: Parts = {};
  const nave: Parts = {};
  const tower: Parts = {};
  const fleche: Parts = {};
  const statue: Parts = {};

  // Nave: the clerestory walls (17 m), Romanesque buttress strips and windows above the aisle roofs.
  put(nave, 'granite', box([-NAVE_X, 0, NAVE_Z0], [NAVE_X, 17, -CROSS_Z]));
  const naveRing: XZ[] = [[-NAVE_X, NAVE_Z0], [NAVE_X, NAVE_Z0], [NAVE_X, -CROSS_Z], [-NAVE_X, -CROSS_Z]];
  const naveDress = dressFacade(naveRing, {
    top: 16.6,
    base: 13.2,
    bay: (-CROSS_Z - NAVE_Z0) / 4,
    buttressWidth: 0.7,
    buttressDepth: 0.4,
    windows: [[14.0, 16.0]],
    windowFrac: 0.3,
    minEdge: 15,
    edges: (p, q) => Math.abs(p[0] - q[0]) < 0.01,
  });
  put(nave, 'granite', naveDress.stone);
  put(nave, 'glass', naveDress.glass);
  put(body, 'slate', gableRoof(-NAVE_X, NAVE_X, NAVE_Z0, -CROSS_Z, 17, 25.5, 'z', 0.4));
  shapes.push({ kind: 'box', centre: [0, 10.5, (NAVE_Z0 - CROSS_Z) / 2], size: [2 * NAVE_X, 21, -CROSS_Z - NAVE_Z0] });

  // Aisles with lean-to roofs, buttresses and windows.
  for (const s of [-1, 1]) {
    const xa = s * NAVE_X;
    const xb = s * AISLE_X;
    put(body, 'granite', box([Math.min(xa, xb), 0, FRONT_Z], [Math.max(xa, xb), 10, -CROSS_Z]));
    put(body, 'slate', slabXY([[xa, 10], [xb + s * 0.35, 9.8], [xa, 13.5]], FRONT_Z - 0.2, -CROSS_Z));
    const ring: XZ[] = [[xa, FRONT_Z], [xb, FRONT_Z], [xb, -CROSS_Z], [xa, -CROSS_Z]];
    const d = dressFacade(ring, {
      top: 9.6,
      base: -1,
      bay: (-CROSS_Z - FRONT_Z) / 4,
      buttressWidth: 1.0,
      buttressDepth: 0.9,
      windows: [[3.5, 7.8]],
      windowFrac: 0.35,
      minEdge: 15,
      edges: (p, q) => Math.abs(p[0] - q[0]) < 0.01 && Math.abs(Math.abs(p[0]) - AISLE_X) < 0.01,
    });
    put(body, 'granite', d.stone);
    put(body, 'glass', d.glass);
  }
  shapes.push({ kind: 'box', centre: [0, 6.75, (FRONT_Z - CROSS_Z) / 2], size: [2 * AISLE_X, 13.5, -CROSS_Z - FRONT_Z] });

  // The classical west front of 1780: pilasters, cornice, pediment, door and window.
  put(body, 'granite', box([-6.2, 0, FRONT_Z], [6.2, 17.4, NAVE_Z0]));
  put(body, 'granite', box([-6.6, 17.4, FRONT_Z - 0.4], [6.6, 18.0, NAVE_Z0]));
  put(body, 'granite', slabXY([[-6.6, 18], [6.6, 18], [0, 21.5]], FRONT_Z - 0.3, NAVE_Z0));
  put(body, 'granite', box([-6.6, 7.6, FRONT_Z - 0.3], [6.6, 8.2, FRONT_Z]));
  for (const x of [-5.7, -2.2, 2.2, 5.7]) put(body, 'granite', box([x - 0.4, 0, FRONT_Z - 0.35], [x + 0.4, 17.4, FRONT_Z]));
  const front = new Soup();
  const pane = (x0: number, x1: number, y0: number, y1: number): void => {
    front.append(new Soup().quad([x0, y0, FRONT_Z - 0.06], [x1, y0, FRONT_Z - 0.06], [x1, y1, FRONT_Z - 0.06], [x0, y1, FRONT_Z - 0.06]).orientToward([0, 0, -1]));
  };
  pane(-1.3, 1.3, 0.3, 5.6);
  pane(-1.4, 1.4, 9.2, 14.6);
  pane(-4.3, -3.6, 9.6, 13.8);
  pane(3.6, 4.3, 9.6, 13.8);
  put(body, 'glass', front);
  shapes.push({ kind: 'box', centre: [0, 9.75, (FRONT_Z - 0.4 + NAVE_Z0) / 2], size: [13.2, 19.5, NAVE_Z0 - FRONT_Z + 0.4] });

  // Transept: gable roof along x, great windows in the gable ends, corner buttresses.
  put(body, 'granite', box([TRANS_S, 0, -CROSS_Z], [TRANS_N, 17, CROSS_Z]));
  put(body, 'slate', gableRoof(TRANS_S, TRANS_N, -CROSS_Z, CROSS_Z, 17, 24, 'x', 0.35));
  const tg = new Soup();
  for (const [x, nx] of [[TRANS_N + 0.06, 1], [TRANS_S - 0.06, -1]] as const) {
    tg.append(new Soup().quad([x, 6, -1.6], [x, 6, 1.6], [x, 14.5, 1.6], [x, 14.5, -1.6]).orientToward([nx, 0, 0]));
  }
  for (const [p, q] of [[[TRANS_N, CROSS_Z], [AISLE_X, CROSS_Z]], [[-AISLE_X, CROSS_Z], [TRANS_S, CROSS_Z]], [[AISLE_X, -CROSS_Z], [TRANS_N, -CROSS_Z]], [[TRANS_S, -CROSS_Z], [-AISLE_X, -CROSS_Z]]] as const) {
    tg.append(windowsOnWall(p, q, [0, Math.sign(p[1])], [[7.5, 14]], 2, 0.3));
  }
  put(body, 'glass', tg);
  for (const x of [TRANS_N, TRANS_S]) {
    for (const z of [-CROSS_Z, CROSS_Z]) put(body, 'granite', box([x - 0.7, -1, z - 0.7], [x + 0.7, 16.4, z + 0.7]));
  }
  shapes.push({ kind: 'box', centre: [(TRANS_N + TRANS_S) / 2, 10.25, 0], size: [TRANS_N - TRANS_S, 20.5, 2 * CROSS_Z] });

  // Choir: tall clerestory with the apse of five sides, buttresses with pinnacles, roof.
  const choir: XZ[] = [[CHOIR_X, CROSS_Z], [CHOIR_X, APSE_Z], ...apsePoints(CHOIR_X), [-CHOIR_X, APSE_Z], [-CHOIR_X, CROSS_Z]];
  put(body, 'granite', extrude(choir, 0, CHOIR_TOP));
  const cd = dressFacade(choir, {
    top: CHOIR_TOP - 0.4,
    base: 13,
    bay: 5.1,
    buttressWidth: 0.8,
    buttressDepth: 0.7,
    pinnacle: 2.5,
    windows: [[16.5, 26]],
    windowFrac: 0.5,
    minEdge: 2.5,
    edges: (p, q) => !(Math.abs(p[1] - CROSS_Z) < 0.01 && Math.abs(q[1] - CROSS_Z) < 0.01),
  });
  put(body, 'granite', cd.stone);
  put(body, 'glass', cd.glass);
  put(body, 'slate', gableRoof(-CHOIR_X, CHOIR_X, CROSS_Z, APSE_Z, CHOIR_TOP, 37.5, 'z', 0.3));
  put(body, 'slate', extrude([[CHOIR_X + 0.3, APSE_Z], ...apsePoints(CHOIR_X + 0.3), [-CHOIR_X - 0.3, APSE_Z]], CHOIR_TOP, 37.5, [], 0, [0, APSE_Z]));
  shapes.push({ kind: 'box', centre: [0, 16, (CROSS_Z + APSE_Z + CHOIR_X) / 2], size: [2 * CHOIR_X, 32, APSE_Z + CHOIR_X - CROSS_Z] });

  // Chevet: ambulatory and radiating chapels, their roofs leaning on the choir.
  put(body, 'granite', extrude(CHEVET, -1, 11));
  const ch = dressFacade(CHEVET, {
    top: 10.6,
    base: -1,
    bay: 4.2,
    buttressWidth: 0.9,
    buttressDepth: 0.8,
    pinnacle: 1.6,
    windows: [[3, 8.6]],
    windowFrac: 0.4,
    minEdge: 4,
    edges: (p, q) => !(Math.abs(p[1] - CROSS_Z) < 0.01 && Math.abs(q[1] - CROSS_Z) < 0.01),
  });
  put(body, 'granite', ch.stone);
  put(body, 'glass', ch.glass);
  put(body, 'slate', extrude(offsetRing(CHEVET, 0.35), 11, 15.5, [], 0.33, [0, 15]));
  shapes.push(prismShape(CHEVET, 0, 13));

  // Flying buttresses: piers with pinnacles round the chevet, flyers to the choir clerestory.
  const flyer = (px: number, pz: number, wx: number, wz: number): void => {
    put(body, 'granite', box([px - 0.65, -1, pz - 0.65], [px + 0.65, 16, pz + 0.65]));
    put(body, 'granite', spire(px, pz, 0.75, 16, 21, 4, 45));
    const dx = wx - px;
    const dz = wz - pz;
    const len = Math.hypot(dx, dz);
    put(body, 'granite', beam([px + (dx / len) * 0.6, 14.6, pz + (dz / len) * 0.6], [wx, 24.5, wz], 0.6, 1.0));
    shapes.push({ kind: 'box', centre: [px, 10.5, pz], size: [1.3, 21, 1.3] });
  };
  for (const s of [-1, 1]) {
    for (const deg of [11, 37, 67]) {
      const a = (deg * Math.PI) / 180;
      flyer(s * 15 * Math.sin(a), APSE_Z + 15 * Math.cos(a), s * (CHOIR_X + 0.2) * Math.sin(a), APSE_Z + (CHOIR_X + 0.2) * Math.cos(a));
    }
    for (const z of [10, 15]) flyer(s * 14, z, s * (CHOIR_X + 0.2), z);
  }

  // Crossing tower: belfry with paired openings, cornice, balustrade and corner pinnacles.
  put(tower, 'granite', box([-TOWER_X, 17, -TOWER_Z], [TOWER_X, TOWER_TOP, TOWER_Z]));
  put(tower, 'granite', box([-TOWER_X - 0.4, TOWER_TOP, -TOWER_Z - 0.4], [TOWER_X + 0.4, TOWER_TOP + 0.6, TOWER_Z + 0.4]));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * TOWER_X;
      const cz = sz * TOWER_Z;
      put(tower, 'granite', box([cx - 0.55, 17, cz - 0.55], [cx + 0.55, TOWER_TOP, cz + 0.55]));
      put(tower, 'granite', prism(cx, cz, 0.6, TOWER_TOP + 0.6, 37.2, 4, 45));
      put(tower, 'granite', spire(cx, cz, 0.6, 37.2, 40.5, 4, 45));
    }
  }
  const rail = (a: V3, b: V3): void => put(tower, 'granite', beam(a, b, 0.3, 1.0));
  const ry = TOWER_TOP + 1.1;
  const bx = TOWER_X + 0.2;
  const bz = TOWER_Z + 0.2;
  rail([-bx, ry, -bz], [bx, ry, -bz]);
  rail([bx, ry, -bz], [bx, ry, bz]);
  rail([bx, ry, bz], [-bx, ry, bz]);
  rail([-bx, ry, bz], [-bx, ry, -bz]);
  const tw = new Soup();
  for (const [p, q, n] of [
    [[TOWER_X, -TOWER_Z], [TOWER_X, TOWER_Z], [1, 0]],
    [[-TOWER_X, TOWER_Z], [-TOWER_X, -TOWER_Z], [-1, 0]],
    [[-TOWER_X, -TOWER_Z], [TOWER_X, -TOWER_Z], [0, -1]],
    [[TOWER_X, TOWER_Z], [-TOWER_X, TOWER_Z], [0, 1]],
  ] as const) {
    tw.append(windowsOnWall(p, q, n, [[26, 33.4]], 2, 0.26));
    tw.append(windowsOnWall(p, q, n, [[20.5, 23]], 1, 0.2));
  }
  put(tower, 'glass', tw);
  shapes.push({ kind: 'box', centre: [0, (TOWER_TOP + 1.6) / 2, 0], size: [2 * TOWER_X + 0.8, TOWER_TOP + 1.6, 2 * TOWER_Z + 0.8] });

  // The neo-Gothic spire: the octagonal stage with lancets, gablets and pinnacles, then the
  // crocketed octagonal spire with two collars.
  put(fleche, 'granite', prism(0, 0, LANTERN_R, TOWER_TOP, SPIRE_BASE, 8, 22.5));
  const lw = new Soup();
  for (let k = 0; k < 8; k += 1) {
    const phi = (45 * k * Math.PI) / 180;
    const f = new Frame(0, 0, 45 * k - 90);
    const apothem = LANTERN_R * Math.cos(Math.PI / 8);
    put(fleche, 'granite', f.place(slabXY([[-1.55, SPIRE_BASE - 0.2], [1.55, SPIRE_BASE - 0.2], [0, SPIRE_BASE + 3.2]], apothem - 0.4, apothem)));
    lw.append(new Soup().quad(f.p(-0.6, 36.8, apothem + 0.05), f.p(0.6, 36.8, apothem + 0.05), f.p(0.6, 42.6, apothem + 0.05), f.p(-0.6, 42.6, apothem + 0.05)).orientToward([Math.cos(phi), 0, Math.sin(phi)]));
    const va = ((22.5 + 45 * k) * Math.PI) / 180;
    put(fleche, 'granite', spire(LANTERN_R * 0.95 * Math.cos(va), LANTERN_R * 0.95 * Math.sin(va), 0.34, SPIRE_BASE - 0.2, 48.5, 4, 45));
  }
  put(fleche, 'glass', lw);
  const spireR = 3.1;
  put(fleche, 'lead', spire(0, 0, spireR, SPIRE_BASE, SPIRE_TIP, 8, 22.5));
  const rAt = (yy: number): number => spireR * (1 - (yy - SPIRE_BASE) / (SPIRE_TIP - SPIRE_BASE));
  for (const yc of [54, 64]) put(fleche, 'lead', prism(0, 0, rAt(yc) + 0.15, yc, yc + 0.45, 8, 22.5));
  for (let k = 0; k < 8; k += 1) {
    const va = ((22.5 + 45 * k) * Math.PI) / 180;
    for (let yc = 46.5; yc < SPIRE_TIP - 3; yc += 2.8) {
      const r = rAt(yc) + 0.12;
      const cx = r * Math.cos(va);
      const cz = r * Math.sin(va);
      put(fleche, 'lead', box([cx - 0.2, yc - 0.25, cz - 0.2], [cx + 0.2, yc + 0.25, cz + 0.2]));
    }
  }
  shapes.push({ kind: 'cylinder', base: [0, TOWER_TOP, 0], radius: LANTERN_R, height: SPIRE_BASE - TOWER_TOP });
  shapes.push({ kind: 'frustum', base: [0, SPIRE_BASE, 0], height: SPIRE_TIP - SPIRE_BASE, radiusBottom: spireR, radiusTop: 0 });

  // Saint Michael (Fremiet, 1897): robed figure on the tip, wings, the sword raised.
  const sy = SPIRE_TIP;
  put(statue, 'gold', tube([0, sy, 0], [0, sy + 1.6, 0], 0.32, 0.22, { segments: 10 }));
  put(statue, 'gold', tube([0, sy + 1.6, 0], [0, sy + 2.25, 0], 0.22, 0.26, { segments: 10 }));
  put(statue, 'gold', ellipsoid([0, sy + 2.42, 0], [0.13, 0.17, 0.13], 8, 5));
  for (const s of [-1, 1]) put(statue, 'gold', beam([s * 0.12, sy + 2.1, -0.12], [s * 0.72, sy + 2.95, -0.36], 0.42, 0.06));
  put(statue, 'gold', tube([0.2, sy + 2.15, 0.02], [0.38, sy + 2.75, 0.05], 0.07, 0.06, { segments: 6 }));
  put(statue, 'gold', box([0.35, sy + 2.7, 0.02], [0.41, SWORD_TIP, 0.08]));
  put(statue, 'gold', box([0.26, sy + 2.68, 0.02], [0.5, sy + 2.76, 0.08]));
  shapes.push({ kind: 'cylinder', base: [0, SPIRE_TIP, 0], radius: 0.45, height: SWORD_TIP - SPIRE_TIP });

  return { body, nave, tower, fleche, statue };
}

// ---------------------------------------------------------------------------------------------
// The abbey buildings round the church

interface Block {
  ring: readonly XZ[];
  top: number;
  roof?: number;
  /** 'rooms': a row of windows per storey; 'slits': a few narrow openings (crypts, substructures). */
  windows?: 'rooms' | 'slits';
  /** Spacing of buttress strips on the long walls (none when absent). */
  buttresses?: number;
}

function abbey(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const blocks: Block[] = [
    // Crypts and substructures under the church, up to its floor.
    { ring: ABBEY, top: 0, windows: 'slits' },
    { ring: [[-10.6, -29.6], [10.6, -29.6], [10.6, -20], [-10.6, -20]], top: 0, windows: 'slits' },
    { ring: [[-20.1, -6.4], [19.2, -6.4], [19.2, 6.4], [-20.1, 6.4]], top: 0 },
    { ring: TERRACE, top: 0, windows: 'slits', buttresses: 7 },
    { ring: SOUTH_WEST, top: -7, roof: 4.5, windows: 'rooms', buttresses: 7 },
    { ring: SOUTH_WEST_2, top: -5, roof: 4, windows: 'rooms' },
    { ring: COURT, top: -8 },
    { ring: COURT_HOUSE_A, top: -4, roof: 3, windows: 'rooms' },
    { ring: COURT_HOUSE_B, top: -4, roof: 3, windows: 'rooms' },
    { ring: LODGINGS, top: 3, roof: 6.5, windows: 'rooms', buttresses: 6 },
    { ring: BELLE_CHAISE, top: 1, roof: 6, windows: 'rooms' },
    { ring: BELLE_ANNEX, top: -14, roof: 3.5, windows: 'rooms' },
    { ring: CHATELET, top: -9, windows: 'slits' },
    { ring: EAST_HOUSE, top: -19, roof: 3.5, windows: 'rooms' },
    { ring: NORTH_WEST, top: -1, roof: 4, windows: 'rooms', buttresses: 7 },
    { ring: NORTH_WEST_2, top: -5, roof: 4, windows: 'slits' },
  ];
  for (const b of blocks) {
    put(p, 'granite', extrude(b.ring, Y_FOUND, b.top));
    if (b.roof !== undefined) put(p, 'slate', extrude(hull(offsetRing(b.ring, 0.3)), b.top, b.top + b.roof, [], 0.28));
    if (b.windows === 'rooms') put(p, 'glass', windowsOnRing(b.ring, abbeyRows(b.top), 4.5, 0.28, 3));
    if (b.windows === 'slits') {
      const rows: [number, number][] = [];
      for (let y0 = Y_PLATEAU + 6; y0 + 2.5 < b.top - 2; y0 += 9) rows.push([y0, y0 + 2.5]);
      put(p, 'glass', windowsOnRing(b.ring, rows, 6, 0.12, 5));
    }
    if (b.buttresses !== undefined) {
      put(p, 'granite', dressFacade(b.ring, { top: b.top - 1.2, base: Y_PLATEAU - 1, bay: b.buttresses, buttressWidth: 1.4, buttressDepth: 0.9, minEdge: 8 }).stone);
    }
    shapes.push(prismShape(b.ring, Y_FOUND, b.top + (b.roof ?? 0) / 2));
  }
  // Parapet of the west terrace (open toward the west front of the church).
  for (let i = 0; i < TERRACE.length; i += 1) {
    const a = TERRACE[i];
    const b = TERRACE[(i + 1) % TERRACE.length];
    if (Math.abs(a[1] + 29) < 0.5 && Math.abs(b[1] + 29) < 0.5) continue;
    const n = outward(a, b, ringArea(TERRACE) > 0);
    put(p, 'granite', beam([a[0] - n[0] * 0.25, 0.55, a[1] - n[1] * 0.25], [b[0] - n[0] * 0.25, 0.55, b[1] - n[1] * 0.25], 0.5, 1.1));
  }
  // The Chatelet: two round turrets flanking the gate, merlons on the walls.
  const gate: [XZ, XZ] = [[-4.6, 62.4], [-16.2, 57.4]];
  const gn = outward(gate[0], gate[1], ringArea(CHATELET) > 0);
  for (const t of [0.3, 0.7]) {
    const cx = gate[0][0] + (gate[1][0] - gate[0][0]) * t + gn[0] * 0.8;
    const cz = gate[0][1] + (gate[1][1] - gate[0][1]) * t + gn[1] * 0.8;
    put(p, 'granite', tube([cx, Y_FOUND, cz], [cx, -6, cz], 2.0, 2.0, { segments: 12 }));
    put(p, 'granite', tube([cx, -6.6, cz], [cx, -5.6, cz], 2.35, 2.35, { segments: 12 }));
    shapes.push({ kind: 'cylinder', base: [cx, Y_FOUND, cz], radius: 2.35, height: -5.6 - Y_FOUND });
  }
  const gm: XZ = [(gate[0][0] + gate[1][0]) / 2, (gate[0][1] + gate[1][1]) / 2];
  const gu: XZ = [(gate[1][0] - gate[0][0]) / 12.6, (gate[1][1] - gate[0][1]) / 12.6];
  put(p, 'glass', new Soup().quad(
    [gm[0] - gu[0] * 1.5 + gn[0] * 0.07, Y_PLATEAU, gm[1] - gu[1] * 1.5 + gn[1] * 0.07],
    [gm[0] + gu[0] * 1.5 + gn[0] * 0.07, Y_PLATEAU, gm[1] + gu[1] * 1.5 + gn[1] * 0.07],
    [gm[0] + gu[0] * 1.5 + gn[0] * 0.07, Y_PLATEAU + 5, gm[1] + gu[1] * 1.5 + gn[1] * 0.07],
    [gm[0] - gu[0] * 1.5 + gn[0] * 0.07, Y_PLATEAU + 5, gm[1] - gu[1] * 1.5 + gn[1] * 0.07],
  ).orientToward([gn[0], 0, gn[1]]));
  const cc = ringArea(CHATELET) > 0;
  for (let i = 0; i < CHATELET.length; i += 1) {
    const a = CHATELET[i];
    const b = CHATELET[(i + 1) % CHATELET.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 4) put(p, 'granite', merlons(a, b, outward(a, b, cc), -9, -9));
  }
  // Foundations of La Merveille below its own node (it stands on the plateau).
  put(p, 'granite', extrude(MERVEILLE_WEST, Y_FOUND, Y_PLATEAU));
  put(p, 'granite', extrude(MERVEILLE_EAST, Y_FOUND, Y_PLATEAU));
  return p;
}

// ---------------------------------------------------------------------------------------------
// La Merveille

function merveille(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  // West block up to the floor of the cloister; the cloister on it.
  put(p, 'granite', extrude(MERVEILLE_WEST, Y_PLATEAU, 0));
  shapes.push(prismShape(MERVEILLE_WEST, Y_PLATEAU, 0));
  put(p, 'granite', extrude(CLOISTER_OUT, 0, 6.5, [offsetRing(CLOISTER_OUT, -0.9)]));
  put(p, 'garth', extrude(CLOISTER_IN, 0, 0.06));
  put(p, 'pale', extrude(offsetRing(CLOISTER_IN, 1.2), 3.0, 3.6, [CLOISTER_IN]));
  for (let i = 0; i < 4; i += 1) {
    const j = (i + 1) % 4;
    const o0 = CLOISTER_EAVES[i];
    const o1 = CLOISTER_EAVES[j];
    const i0 = CLOISTER_IN[i];
    const i1 = CLOISTER_IN[j];
    put(p, 'slate', quadSlab([o0[0], 6.6, o0[1]], [o1[0], 6.6, o1[1]], [i1[0], 3.6, i1[1]], [i0[0], 3.6, i0[1]], 0.3));
    // The staggered double colonnade of the cloister.
    const len = Math.hypot(i1[0] - i0[0], i1[1] - i0[1]);
    const u: XZ = [(i1[0] - i0[0]) / len, (i1[1] - i0[1]) / len];
    const n = outward(i0, i1, ringArea(CLOISTER_IN) > 0);
    const count = Math.round(len / 1.5);
    for (let k = 0; k <= count; k += 1) {
      for (const [off, shift] of [[0.25, 0], [0.95, 0.5]] as const) {
        const t = Math.min(len, ((k + shift) * len) / count);
        const cx = i0[0] + u[0] * t + n[0] * off;
        const cz = i0[1] + u[1] * t + n[1] * off;
        put(p, 'pale', box([cx - 0.11, 0, cz - 0.11], [cx + 0.11, 3.0, cz + 0.11]));
      }
    }
    const mid0: XZ = [(o0[0] + i0[0]) / 2, (o0[1] + i0[1]) / 2];
    const mid1: XZ = [(o1[0] + i1[0]) / 2, (o1[1] + i1[1]) / 2];
    const width = (Math.hypot(o0[0] - i0[0], o0[1] - i0[1]) + Math.hypot(o1[0] - i1[0], o1[1] - i1[1])) / 2;
    shapes.push(beamShape([mid0[0], 3.3, mid0[1]], [mid1[0], 3.3, mid1[1]], width, 6.6));
  }

  // East block: the almonry and the Guests' Hall under the refectory, the rooms south of it.
  put(p, 'granite', extrude(MERVEILLE_EAST, Y_PLATEAU, -2));
  shapes.push(prismShape(MERVEILLE_EAST, Y_PLATEAU, -2));
  const [c0, c1] = NORTH_FACE_EAST;
  const faceLen = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]);
  const bearing = (Math.atan2(-(c1[0] - c0[0]), c1[1] - c0[1]) * 180) / Math.PI;
  const ref = new Frame(c0[0], c0[1], bearing);
  put(p, 'granite', ref.place(box([-REFECTORY_W, -2, 0], [0, 5.5, faceLen])));
  put(p, 'slate', ref.place(gableRoof(-REFECTORY_W, 0, 0, faceLen, 5.5, 11.7, 'z', 0.3)));
  shapes.push(ref.box([-REFECTORY_W, -2, 0], [0, 8.6, faceLen]));
  const rw = new Soup();
  const s0 = ref.xz(-REFECTORY_W, 0);
  const s1 = ref.xz(-REFECTORY_W, faceLen);
  const sn = ref.dir([-1, 0, 0]);
  rw.append(windowsOnWall(s0, s1, [sn[0], sn[2]], [[0, 4.5]], 9, 0.3));
  const e0 = ref.xz(0, faceLen);
  const e1 = ref.xz(-REFECTORY_W, faceLen);
  const en = ref.dir([0, 0, 1]);
  rw.append(windowsOnWall(e0, e1, [en[0], en[2]], [[-0.5, 5], [-14, -8], [-24, -21]], 3, 0.3));
  put(p, 'glass', rw);
  // The Tour des Corbins at the north-east corner.
  put(p, 'granite', ref.place(box([-4.2, Y_PLATEAU, faceLen - 1.4], [0.2, 8.5, faceLen + 2.6])));
  put(p, 'slate', ref.place(extrude([[-4.4, faceLen - 1.6], [0.4, faceLen - 1.6], [0.4, faceLen + 2.8], [-4.4, faceLen + 2.8]], 8.5, 11.4, [], 0)));
  shapes.push(ref.box([-4.2, Y_PLATEAU, faceLen - 1.4], [0.2, 10, faceLen + 2.6]));

  // The north faces: buttresses (fifteen) and the windows of the three storeys between them.
  const faces: { face: readonly [XZ, XZ]; bays: number; first: number; capY: number; rows: [number, number, number][] }[] = [
    { face: NORTH_FACE_WEST, bays: 6, first: 1, capY: -0.5, rows: [[-25.5, -22.5, 0.16], [-16.5, -9.5, 0.3], [1.2, 4.6, 0.35]] },
    { face: NORTH_FACE_EAST, bays: 8, first: 0, capY: 3.5, rows: [[-25, -21, 0.18], [-15, -8, 0.3], [-0.5, 4.6, 0.45]] },
  ];
  const glass = new Soup();
  for (const { face, bays, first, capY, rows } of faces) {
    const [a, b] = face;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const brg = (Math.atan2(-(b[0] - a[0]), b[1] - a[1]) * 180) / Math.PI;
    const f = new Frame(a[0], a[1], brg);
    const nd = f.dir([1, 0, 0]);
    for (const [y0, y1, frac] of rows) glass.append(windowsOnWall(a, b, [nd[0], nd[2]], [[y0, y1]], bays, frac));
    for (let k = first; k <= bays; k += 1) {
      const t = (k * len) / bays;
      put(p, 'granite', f.place(box([-0.3, Y_PLATEAU, t - 0.8], [2.2, -10, t + 0.8])));
      put(p, 'granite', f.place(box([-0.3, -10, t - 0.65], [1.4, capY, t + 0.65])));
      put(p, 'granite', f.place(slabXY([[-0.3, capY], [1.4, capY], [-0.3, capY + 1.9]], t - 0.65, t + 0.65)));
      put(p, 'granite', f.place(slabXY([[1.4, -10], [2.2, -10], [1.4, -9.0]], t - 0.8, t + 0.8)));
      shapes.push(f.box([-0.3, Y_PLATEAU, t - 0.8], [2.2, capY, t + 0.8]));
    }
  }
  put(p, 'glass', glass);
  return p;
}

// ---------------------------------------------------------------------------------------------
// The village and the ramparts

function town(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  HOUSES.forEach((rec, index) => {
    const ring: XZ[] = [];
    for (let k = 1; k + 1 < rec.length; k += 2) ring.push([rec[k], rec[k + 1]]);
    const c = centroid(ring);
    // Tower outlines are built with the ramparts.
    if (TOWERS.some((t) => Math.hypot(c[0] - t.x, c[1] - t.z) < 4.5)) return;
    const gs = ring.map(([x, z]) => groundMsl(x, z));
    const gMin = Math.min(...gs);
    const gMean = (gs.reduce((a, b) => a + b, 0) + groundMsl(c[0], c[1])) / (gs.length + 1);
    const eavesMsl = gMean + (rec[0] > 5 ? rec[0] : 8);
    const bottom = y(gMin) - 2;
    const eaves = y(eavesMsl);
    let perimeter = 0;
    for (let i = 0; i < ring.length; i += 1) {
      const q = ring[(i + 1) % ring.length];
      perimeter += Math.hypot(q[0] - ring[i][0], q[1] - ring[i][1]);
    }
    const width = (3 * Math.abs(ringArea(ring))) / perimeter;
    const rise = Math.min(5, Math.max(2.2, 0.5 * width));
    put(p, index % 3 === 0 ? 'render' : 'house', extrude(ring, bottom, eaves));
    put(p, 'roof', extrude(offsetRing(ring, 0.3), eaves, eaves + rise, [], 0.3, c));
    const ccw = ringArea(ring) > 0;
    const win = new Soup();
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 2.5) continue;
      const g = groundMsl((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      const rows: [number, number][] = [];
      for (let r = 1.3; g + r + 1.4 < eavesMsl - 0.6; r += 2.8) rows.push([y(g + r), y(g + r + 1.4)]);
      win.append(windowsOnWall(a, b, outward(a, b, ccw), rows, Math.max(1, Math.round(len / 3.2)), 0.32));
    }
    put(p, 'glass', win);
    shapes.push(prismShape(ring, bottom, eaves + rise / 2));
  });
  return p;
}

function ramparts(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const line = RAMPART_LINE;
  const bottom = y(-2);
  const thick = 2.6;
  // Outward normal of each segment: the side off the island (or away from the summit).
  const normals: XZ[] = [];
  for (let i = 0; i + 1 < line.length; i += 1) {
    const a = line[i];
    const b = line[i + 1];
    let n = outward(a, b, true);
    const m: XZ = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const plus = inRing(ISLAND, m[0] + n[0] * 1.5, m[1] + n[1] * 1.5);
    const minus = inRing(ISLAND, m[0] - n[0] * 1.5, m[1] - n[1] * 1.5);
    const flip = plus === minus ? n[0] * m[0] + n[1] * (m[1] - 10) < 0 : plus;
    if (flip) n = [-n[0], -n[1]];
    normals.push(n);
  }
  // Wall top at each point: 15 m above the sea, at least 4.5 m above the ground behind it.
  const tops = line.map((pt, i) => {
    const n0 = normals[Math.max(0, i - 1)];
    const n1 = normals[Math.min(normals.length - 1, i)];
    const nx = (n0[0] + n1[0]) / 2;
    const nz = (n0[1] + n1[1]) / 2;
    return y(Math.max(15, groundMsl(pt[0] - nx * 6, pt[1] - nz * 6) + 4.5));
  });
  for (let i = 0; i + 1 < line.length; i += 1) {
    const n = normals[i];
    const a = line[i];
    const b = line[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u: XZ = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const a2: XZ = [a[0] - u[0] * 0.8, a[1] - u[1] * 0.8];
    const b2: XZ = [b[0] + u[0] * 0.8, b[1] + u[1] * 0.8];
    put(p, 'granite', wallSegment(a2, b2, n, thick, bottom, tops[i], tops[i + 1]));
    put(p, 'granite', merlons(a, b, n, tops[i], tops[i + 1]));
    const top = Math.max(tops[i], tops[i + 1]);
    const ca: V3 = [a2[0] - n[0] * thick / 2, (bottom + top) / 2, a2[1] - n[1] * thick / 2];
    const cb: V3 = [b2[0] - n[0] * thick / 2, (bottom + top) / 2, b2[1] - n[1] * thick / 2];
    shapes.push(beamShape(ca, cb, thick, top - bottom));
  }
  // The Tour Boucle bastion, filled to the wall top.
  const bastionTop = Math.max(...BASTION.map(([bx, bz]) => tops[line.findIndex(([lx, lz]) => lx === bx && lz === bz)]));
  put(p, 'granite', extrude(BASTION, bottom, bastionTop - 0.05));
  shapes.push(prismShape(BASTION, bottom, bastionTop));
  // Round towers: crenellated, taller than the walls; the Tour Gabriel with its watch turret.
  for (const t of TOWERS) {
    const nearest = line.reduce((best, pt, i) => (Math.hypot(pt[0] - t.x, pt[1] - t.z) < Math.hypot(line[best][0] - t.x, line[best][1] - t.z) ? i : best), 0);
    const ground = groundMsl(t.x, t.z);
    const top = Math.max(tops[nearest] + 3.5, y(ground + 12));
    const base = Math.min(bottom, y(ground) - 3);
    put(p, 'granite', tube([t.x, base, t.z], [t.x, top, t.z], t.r, t.r, { segments: 20 }));
    put(p, 'granite', tube([t.x, top - 0.7, t.z], [t.x, top, t.z], t.r + 0.35, t.r + 0.35, { segments: 20 }));
    const count = Math.round((2 * Math.PI * t.r) / 2.5);
    for (let k = 0; k < count; k += 1) {
      const a = (2 * Math.PI * k) / count;
      const r = t.r + 0.05;
      const cx = t.x + r * Math.cos(a);
      const cz = t.z + r * Math.sin(a);
      const tx = -Math.sin(a) * 0.55;
      const tz = Math.cos(a) * 0.55;
      put(p, 'granite', beam([cx - tx, top + 0.55, cz - tz], [cx + tx, top + 0.55, cz + tz], 0.6, 1.1));
    }
    shapes.push({ kind: 'cylinder', base: [t.x, base, t.z], radius: t.r + 0.35, height: top + 1.1 - base });
    if (t.turret) {
      const tx = t.x + 0.5;
      const tz = t.z + 1.8;
      put(p, 'granite', tube([tx, top - 1, tz], [tx, top + 4.5, tz], 2.9, 2.9, { segments: 14 }));
      put(p, 'roof', tube([tx, top + 4.5, tz], [tx, top + 8.5, tz], 3.3, 0, { segments: 14 }));
      shapes.push({ kind: 'cylinder', base: [tx, top, tz], radius: 2.9, height: 6.5 });
    }
  }
  return p;
}

// ---------------------------------------------------------------------------------------------

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('mont-saint-michel', PALETTE);
  const shapes: CollisionShape[] = [];
  const c = church(shapes);
  const churchNode = model.node('church', [0, 10, 0]);
  model.add(churchNode, mats(c.body), 35);
  model.add(model.node('nave', [0, 10, -16], churchNode), mats(c.nave), 35);
  const towerNode = model.node('tower', [0, 30, 0], churchNode);
  model.add(towerNode, mats(c.tower), 35);
  model.add(model.node('fleche', [0, SPIRE_BASE, 0], towerNode), mats(c.fleche), 35);
  model.add(model.node('statue', [0, SPIRE_TIP, 0], towerNode), mats(c.statue), 35);
  model.add(model.node('abbey', [0, Y_PLATEAU, 0]), mats(abbey(shapes)), 35);
  model.add(model.node('merveille', [32, Y_PLATEAU, 20]), mats(merveille(shapes)), 35);
  model.add(model.node('village', [-80, -60, 90]), mats(town(shapes)), 35);
  model.add(model.node('ramparts', [-80, -70, 60]), mats(ramparts(shapes)), 35);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

const terrain: LandmarkTerrainZone[] = ZONES.map((zone) => ({
  shape: { kind: 'polygon', points: zone.ring },
  mode: 'flatten',
  heightMslM: zone.msl,
  blendM: zone.blend,
}));

const dimensions: PublishedDimension[] = [
  { what: 'from the floor of the church to the tip of the sword of Saint Michael (78.50 m)', valueM: 78.5, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'statue' }, source: WIKI_ABBEY },
  { what: 'height of the statue of Saint Michael (3.5 m)', valueM: 3.5, toleranceM: 0.2, measure: { kind: 'extent', axis: 'y', node: 'statue' }, source: WIKI_ABBEY },
  { what: 'height of the neo-Gothic spire, the pedestal of the statue (40 m)', valueM: 40, toleranceM: 0.5, measure: { kind: 'extent', axis: 'y', node: 'fleche' }, source: WIKI_ABBEY },
  { what: 'height of the walls of the nave above the floor (17 m)', valueM: 17, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'nave' }, source: WIKI_ABBEY },
  { what: 'height of La Merveille, three storeys (40 m)', valueM: 40, toleranceM: 1, measure: { kind: 'extent', axis: 'y', node: 'merveille' }, source: WIKI_ABBEY },
];

const definition: LandmarkDefinition = {
  id: 'mont-saint-michel',
  anchor: { latDeg: 48.6360136, lonDeg: -1.5115775 },
  anchorNote: 'The crossing of the abbey church under the spire (OpenStreetMap spire part), 11.9 m from the list coordinate.',
  headingDeg: 70,
  headingNote: 'Axis of the abbey church toward the choir (OpenStreetMap nave, crossing and choir parts), east-north-east.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: offsetRing(ISLAND, 3) }],
  terrain,
  placement: {
    samples: [
      [0, 0],
      [0, -50],
      [30, 0],
      [-25, 20],
      [10, 50],
    ],
    rule: 'median',
    baseY: Y_PLATEAU,
    parts: [],
  },
  sources: [
    { label: "Abbaye du Mont-Saint-Michel (Wikipedia, fr): the floor of the church, cloister and refectory 78.60 m above the sea, the entrance 50.30 m, floor to sword 78.50 m, the spire 40 m, the statue 3.5 m, the nave walls 17 m, the choir vault 25 m, La Merveille three storeys 40 m high, the west bays demolished", url: WIKI_ABBEY },
    { label: 'Mont-Saint-Michel (Wikipedia): the tidal island, the village and its walls, the abbey on the summit', url: WIKI_MONT },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): the shore of the island, the church by parts (nave, aisles, transept, tower, spire, choir, chevet, flying buttresses), the outlines of the abbey buildings, La Merveille and the cloister, the houses of the village, the towers and the Tour Boucle', url: OSM },
  ],
  dimensions,
};

export default definition;
