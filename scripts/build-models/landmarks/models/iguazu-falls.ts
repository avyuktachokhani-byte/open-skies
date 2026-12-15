/**
 * Iguazu Falls: the falling water of the Devil's Throat (Garganta del Diablo), the U-shaped
 * chasm at the head of the Iguazu falls where about half the river drops 82 m, with the smooth
 * water running to the brink, the foam and the spray in the throat.
 *
 * The brink is the OpenStreetMap waterfall line of the Devil's Throat (way 27995445). The 30 m
 * elevation data cannot hold the 150 m wide chasm (its floor reads 130-170 m against the river
 * at 181 m above it), so a terrain zone flattens the throat, inside the OpenStreetMap cliff
 * line around it (way 551980154), to 82 m below the upper river.
 *
 * Model frame: heading 0 (+Z north, +X west); origin at the list coordinate, at the level of
 * the river above the falls (y 0 = 181 m above sea level in the data).
 */
import { Model } from '../../lib/model';
import type { LandmarkDefinition, PublishedDimension } from '../types';
import { brinkShapes, crestSpan, WATERFALL_PALETTE, waterfall, type FallSpec } from '../waterfalls';

const WIKI = 'https://en.wikipedia.org/wiki/Iguazu_Falls';
const OSM_THROAT = 'https://www.openstreetmap.org/way/27995445';
const OSM_CLIFF = 'https://www.openstreetmap.org/way/551980154';

/** The river above the falls in the elevation data, and the Devil's Throat's drop. */
const UPPER_MSL = 181;
const DROP = 82;

/** The brink of the Devil's Throat (model x, z: west, north metres from the list coordinate). */
const THROAT: [number, number][] = [
  [-81.1, -97.2],
  [-64.7, -98.7],
  [-54.3, -91.8],
  [-50.7, -82.7],
  [-45.5, -78.4],
  [-36.8, -70.5],
  [-31.9, -68.6],
  [-24.8, -70.6],
  [-11.4, -73.8],
  [1.8, -75.7],
  [7.0, -75.1],
  [16.9, -69.8],
  [26.4, -67.4],
  [35.2, -66.7],
  [41.4, -67.9],
  [49.1, -71.7],
  [63.0, -78.5],
  [67.4, -79.0],
  [70.7, -76.0],
  [70.6, -70.5],
  [70.6, -60.3],
  [71.4, -54.2],
  [70.5, -50.4],
  [67.7, -44.8],
  [62.2, -44.2],
  [58.3, -42.6],
  [53.3, -36.4],
  [53.9, -28.2],
  [58.1, -22.7],
  [60.7, -19.1],
  [66.4, -13.8],
  [75.2, -8.2],
  [80.7, -5.7],
  [87.0, 2.3],
  [93.0, 9.8],
  [95.5, 16.4],
  [101.0, 23.1],
  [109.4, 26.7],
  [112.5, 32.3],
  [120.2, 51.3],
  [125.2, 68.1],
  [129.3, 85.8],
  [133.4, 107.4],
  [140.0, 127.1],
  [152.6, 141.8],
  [154.9, 146.9],
  [174.1, 150.0],
];

/** The cliff around the throat, closed across the canyon downstream (model x, z). */
const CLIFF: [number, number][] = [
  [45, 331],
  [48, 257],
  [0, 183],
  [-23, 124],
  [-23, 81],
  [-35, 66],
  [-65, 52],
  [-99, 16],
  [-98, -16],
  [-86, -35],
  [-81, -44],
  [-85, -65],
  [-87, -85],
  [-81, -97],
  [-54, -92],
  [-45, -78],
  [-32, -69],
  [-11, -74],
  [7, -75],
  [26, -67],
  [41, -68],
  [63, -79],
  [71, -76],
  [71, -60],
  [70, -50],
  [62, -44],
  [53, -36],
  [58, -23],
  [66, -14],
  [81, -6],
  [93, 10],
  [101, 23],
  [113, 32],
  [125, 68],
  [133, 107],
  [153, 142],
  [174, 150],
  [185, 176],
  [229, 144],
  [235, 153],
  [196, 186],
  [186, 216],
  [197, 250],
  [225, 266],
  [256, 272],
  [253, 287],
];

const SPEC: FallSpec = {
  crest: THROAT,
  // The middle of the throat.
  downstream: [20, 60],
  top: 0,
  bottom: -DROP,
  pool: -DROP,
  throwM: 18,
  foamM: 50,
  spacingM: 6,
};

function generate(): Model {
  const model = new Model('iguazu-falls', WATERFALL_PALETTE);
  const { fallingWater: curtain, ...rest } = waterfall(SPEC);
  const node = model.node('throat', [20, 0, 60]);
  model.add(node, rest, 40);
  if (curtain) model.add(model.node('throatCurtain', [20, 0, 60], node), { fallingWater: curtain }, 40);
  return model;
}

let built: Model | null = null;

const dimensions: PublishedDimension[] = [
  { what: "Devil's Throat: height of the fall (82 m)", valueM: DROP, toleranceM: 0.5, measure: { kind: 'extent', axis: 'y', node: 'throatCurtain' }, source: WIKI },
  // The water goes over the brink at the level of the river above it (181 m above sea level in the data).
  { what: 'brink at the level of the river above the falls (elevation data)', valueM: 0, toleranceM: 0.1, measure: { kind: 'max', axis: 'y', node: 'throatCurtain' }, source: WIKI },
  // The curtain spans the brink as mapped, give or take how far the water is thrown out at the bend.
  { what: "Devil's Throat: east-west span of the brink as mapped (OpenStreetMap)", valueM: crestSpan(SPEC, 0), toleranceM: SPEC.throwM + 2, measure: { kind: 'extent', axis: 'x', node: 'throatCurtain' }, source: OSM_THROAT },
  { what: "Devil's Throat: north-south span of the brink as mapped (OpenStreetMap)", valueM: crestSpan(SPEC, 1), toleranceM: SPEC.throwM + 2, measure: { kind: 'extent', axis: 'z', node: 'throatCurtain' }, source: OSM_THROAT },
];

const definition: LandmarkDefinition = {
  id: 'iguazu-falls',
  anchor: { latDeg: -25.6953, lonDeg: -54.4367 },
  anchorNote: "The list coordinate, at the Devil's Throat; the brink is placed from its OpenStreetMap line relative to it.",
  headingDeg: 0,
  headingNote: 'No axis: +Z is north. The brink is drawn as mapped.',
  build: () => {
    built ??= generate();
    return built;
  },
  // The water and spray have none; the rock lip at the brink does.
  collision: brinkShapes(SPEC),
  exclusion: [],
  terrain: [
    {
      shape: { kind: 'polygon', points: CLIFF },
      mode: 'flatten',
      heightMslM: UPPER_MSL - DROP,
      blendM: 25,
    },
  ],
  placement: {
    // On the river above the throat, to the south-east (the data reads 179-181 m there).
    samples: [
      [-100, -150],
      [-60, -130],
      [-150, -180],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: "Iguazu Falls (Wikipedia): the Devil's Throat, U-shaped, 82 m high, 150 m wide and 700 m long", url: WIKI },
    { label: "OpenStreetMap: the Devil's Throat waterfall line (brink)", url: OSM_THROAT },
    { label: 'OpenStreetMap: the cliff around the throat', url: OSM_CLIFF },
  ],
  dimensions,
};

export default definition;
