/**
 * Niagara Falls: the falling water of the Horseshoe Falls (57 m, about 670 m along its brink),
 * the American Falls (21-30 m onto the boulders of its talus) and the Bridal Veil Falls beside
 * it, with the smooth water running to the brinks, the foam and the spray below.
 *
 * The brinks are the upstream edges of the OpenStreetMap waterfall areas (ways 56539663,
 * 217355188 and 515298933). The elevation data holds the whole river, above the falls and
 * below them, at 75 m (the level of Lake Ontario, 11 km away), so two terrain zones put the
 * water back: the gorge near the falls is raised to 101 m (the brink less the Horseshoe Falls'
 * 57 m) and the river above the brinks to 158 m, which is about the height of the banks at
 * the brinks in the same data (Table Rock 149-160 m).
 *
 * Model frame: heading 0 (+Z north, +X west); origin at the list coordinate, at the level of
 * the upper river (y 0 = 158 m above sea level).
 */
import { Model } from '../../lib/model';
import type { LandmarkDefinition, PublishedDimension } from '../types';
import type { CollisionShape } from '../types';
import { brinkShapes, crestSpan, mergeParts, talusShapes, WATERFALL_PALETTE, waterfall, type FallSpec } from '../waterfalls';

const WIKI = 'https://en.wikipedia.org/wiki/Niagara_Falls';
const OSM_HORSESHOE = 'https://www.openstreetmap.org/way/56539663';
const OSM_AMERICAN = 'https://www.openstreetmap.org/way/217355188';

/** Levels above sea level: the river above the brinks, the pool below the Horseshoe Falls. */
const UPPER_MSL = 158;
const HORSESHOE_DROP = 57;
const POOL_MSL = UPPER_MSL - HORSESHOE_DROP;
/** The American and Bridal Veil Falls drop 21-30 m onto their talus. */
const AMERICAN_DROP = 28;

/** Model (x, z) from (east, north) metres relative to the list coordinate. */
function m(points: readonly (readonly [number, number])[]): [number, number][] {
  return points.map(([e, n]) => [-e, n]);
}

const HORSESHOE = m([
  [-304, -137],
  [-281, -146],
  [-261, -177],
  [-241, -225],
  [-213, -257],
  [-166, -285],
  [-139, -306],
  [-110, -309],
  [-65, -340],
  [-25, -342],
  [3, -333],
  [35, -313],
  [43, -293],
  [60, -256],
  [84, -256],
  [115, -254],
  [128, -233],
]);
const AMERICAN = m([
  [343, 425],
  [351, 448],
  [368, 453],
  [377, 471],
  [393, 476],
  [409, 489],
  [417, 506],
  [420, 522],
  [430, 530],
  [435, 548],
  [437, 566],
  [437, 590],
  [441, 610],
  [461, 622],
  [478, 636],
]);
const BRIDAL_VEIL = m([
  [326, 402],
  [308, 425],
]);

const AMERICAN_SPEC: FallSpec = {
  crest: AMERICAN,
  downstream: [-300, 560],
  top: 0,
  bottom: -AMERICAN_DROP,
  pool: POOL_MSL - UPPER_MSL,
  throwM: 6,
  talusM: 34,
  foamM: 40,
};

const HORSESHOE_SPEC: FallSpec = {
  crest: HORSESHOE,
  downstream: [100, -250],
  top: 0,
  bottom: POOL_MSL - UPPER_MSL,
  pool: POOL_MSL - UPPER_MSL,
  throwM: 24,
  foamM: 60,
};

function generate(): Model {
  const model = new Model('niagara-falls', WATERFALL_PALETTE);
  const top = 0;
  const pool = POOL_MSL - UPPER_MSL;
  const horseshoe = waterfall(HORSESHOE_SPEC);
  const { fallingWater: curtain, ...rest } = horseshoe;
  const node = model.node('horseshoe', [100, 0, -250]);
  model.add(node, rest, 40);
  if (curtain) model.add(model.node('horseshoeCurtain', [100, 0, -250], node), { fallingWater: curtain }, 40);
  const american = waterfall(AMERICAN_SPEC);
  const bridal = waterfall({ crest: BRIDAL_VEIL, downstream: [-280, 400], top, bottom: -AMERICAN_DROP, pool, throwM: 4, talusM: 26, foamM: 30, spacingM: 4 });
  const { fallingWater: amCurtain, ...amRest } = american;
  const amNode = model.node('american', [-400, 0, 530]);
  model.add(amNode, mergeParts(amRest, bridal), 40);
  if (amCurtain) model.add(model.node('americanCurtain', [-400, 0, 530], amNode), { fallingWater: amCurtain }, 40);
  return model;
}

let built: Model | null = null;

// The water and spray have none; the rock lips at the brinks and the American Falls' talus do.
const COLLISION: CollisionShape[] = [...brinkShapes(HORSESHOE_SPEC), ...brinkShapes(AMERICAN_SPEC), ...talusShapes(AMERICAN_SPEC)];

/** The river above the falls, bounded downstream by the brinks (model frame). */
const UPPER_RIVER: [number, number][] = [
  ...HORSESHOE,
  ...m([
    [200, -180],
    [330, 380],
  ]),
  ...AMERICAN,
  ...m([
    [700, 700],
    [1500, 600],
    [1500, -1300],
    [-400, -1300],
    [-400, -137],
  ]),
];

const dimensions: PublishedDimension[] = [
  { what: 'Horseshoe Falls: height of the fall (57 m)', valueM: HORSESHOE_DROP, toleranceM: 0.5, measure: { kind: 'extent', axis: 'y', node: 'horseshoeCurtain' }, source: WIKI },
  { what: 'American Falls: fall onto the talus (21-30 m)', valueM: 25.5, toleranceM: 4.5, measure: { kind: 'extent', axis: 'y', node: 'americanCurtain' }, source: WIKI },
  // The curtain spans the brink as mapped, give or take how far the water is thrown out at its ends.
  {
    what: 'Horseshoe Falls: east-west span of the brink as mapped (OpenStreetMap)',
    valueM: crestSpan(HORSESHOE_SPEC, 0),
    toleranceM: HORSESHOE_SPEC.throwM + 2,
    measure: { kind: 'extent', axis: 'x', node: 'horseshoeCurtain' },
    source: OSM_HORSESHOE,
  },
  {
    what: 'American Falls: north-south span of the brink as mapped (OpenStreetMap)',
    valueM: crestSpan(AMERICAN_SPEC, 1),
    toleranceM: AMERICAN_SPEC.throwM + 2,
    measure: { kind: 'extent', axis: 'z', node: 'americanCurtain' },
    source: OSM_AMERICAN,
  },
];

const definition: LandmarkDefinition = {
  id: 'niagara-falls',
  anchor: { latDeg: 43.0799, lonDeg: -79.0747 },
  anchorNote: 'The list coordinate, between the Horseshoe Falls (south-west) and the American Falls (north-east); the falls are placed from their OpenStreetMap outlines relative to it.',
  headingDeg: 0,
  headingNote: 'No axis: +Z is north. The brinks are drawn as mapped.',
  build: () => {
    built ??= generate();
    return built;
  },
  // The water and spray have none; the boulders below the American Falls do.
  collision: COLLISION,
  exclusion: [],
  terrain: [
    {
      // The gorge below the falls, down to the Rainbow Bridge: the data has it at 75 m.
      shape: {
        kind: 'polygon',
        points: m([
          [-540, -330],
          [540, -330],
          [540, 950],
          [-540, 950],
        ]),
      },
      mode: 'raise',
      heightMslM: POOL_MSL,
      blendM: 300,
    },
    {
      // The river above the brinks (only water and low banks are below this height).
      shape: { kind: 'polygon', points: UPPER_RIVER },
      mode: 'raise',
      heightMslM: UPPER_MSL,
      blendM: 0,
    },
  ],
  placement: {
    // On the upper river, south of the Horseshoe Falls (the raised surface: y 0 is 158 m).
    samples: m([
      [300, -700],
      [250, -650],
      [350, -750],
    ]),
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Niagara Falls (Wikipedia): Horseshoe Falls 57 m high; American Falls 21-30 m to the boulders at its base', url: WIKI },
    { label: 'OpenStreetMap: Horseshoe Falls waterfall area (brink, base)', url: OSM_HORSESHOE },
    { label: 'OpenStreetMap: American Falls and Bridal Veil Falls waterfall areas', url: OSM_AMERICAN },
  ],
  dimensions,
};

export default definition;
