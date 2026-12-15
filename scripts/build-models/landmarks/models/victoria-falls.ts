/**
 * Victoria Falls (Mosi-oa-Tunya): the falling water of the Zambezi along the whole 1.7 km lip
 * of the First Gorge, the smooth river running to the brink, the foam on the floor of the
 * chasm, the spray, and the water leaving through the Boiling Pot outlet.
 *
 * The brink is fitted to OpenStreetMap: the river line mapped along the floor of the chasm (from
 * the Devil's Cataract in the west to the Eastern Cataract) offset 45 m north, which puts the
 * chasm's south rim on the line of the Zimbabwe rain-forest viewpoints (1-15) that face the
 * falls across it. The elevation data reads the Zambezi above the falls at 886 m above sea
 * level and does not hold the 90 m wide chasm at all (it reads the river level across it), so
 * terrain zones raise the river along the brink to 886 m (the data dips at the two cataracts),
 * cut the chasm to 108 m below it (the published height of the falls) and open the outlet
 * south to the Boiling Pot and the Second Gorge.
 *
 * Model frame: heading 0 (+Z north, +X west); origin at the list coordinate, on the river above
 * the falls (y 0 = 886 m above sea level in the data).
 */
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { Model } from '../../lib/model';
import type { LandmarkDefinition, PublishedDimension } from '../types';
import { brinkShapes, crestSpan, mergeParts, WATERFALL_PALETTE, waterfall, type FallSpec } from '../waterfalls';

const WIKI = 'https://en.wikipedia.org/wiki/Victoria_Falls';
const OSM_MAP = 'https://www.openstreetmap.org/#map=16/-17.9250/25.8540';

/** The Zambezi above the falls in the elevation data, and the height of the falls. */
const UPPER_MSL = 886;
const DROP = 108;

/** The brink (model x, z: west, north metres from the list coordinate), west to east. */
const LIP: [number, number][] = [
  [957, 139], [942, 133], [915, 120], [889, 111], [863, 104], [834, 99], [803, 93], [772, 88],
  [742, 82], [711, 77], [680, 72], [650, 66], [618, 61], [588, 54], [558, 48], [530, 40],
  [502, 33], [475, 26], [447, 19], [420, 12], [393, 5], [365, -2], [337, -9], [307, -17],
  [275, -24], [243, -32], [212, -40], [181, -46], [151, -52], [122, -57], [91, -62], [61, -67],
  [30, -73], [-0, -78], [-31, -83], [-61, -88], [-92, -93], [-122, -98], [-151, -103], [-180, -107],
  [-209, -111], [-239, -115], [-268, -119], [-298, -123], [-330, -128], [-363, -135], [-396, -142], [-427, -149],
  [-457, -155], [-487, -160], [-517, -165], [-533, -168],
];

const CHASM: [number, number][] = [
  [957, 139], [942, 133], [915, 120], [889, 111], [863, 104], [834, 99], [803, 93], [772, 88],
  [742, 82], [711, 77], [680, 72], [650, 66], [618, 61], [588, 54], [558, 48], [530, 40],
  [502, 33], [475, 26], [447, 19], [420, 12], [393, 5], [365, -2], [337, -9], [307, -17],
  [275, -24], [243, -32], [212, -40], [181, -46], [151, -52], [122, -57], [91, -62], [61, -67],
  [30, -73], [-0, -78], [-31, -83], [-61, -88], [-92, -93], [-122, -98], [-151, -103], [-180, -107],
  [-209, -111], [-239, -115], [-268, -119], [-298, -123], [-330, -128], [-363, -135], [-396, -142], [-427, -149],
  [-457, -155], [-487, -160], [-517, -165], [-533, -168], [-517, -257], [-502, -254], [-472, -249], [-441, -244],
  [-409, -237], [-376, -230], [-344, -223], [-314, -217], [-285, -212], [-257, -208], [-227, -204], [-198, -200],
  [-168, -196], [-138, -192], [-107, -187], [-77, -182], [-46, -177], [-16, -172], [15, -166], [45, -161],
  [76, -156], [106, -151], [137, -146], [168, -140], [199, -134], [232, -127], [264, -120], [296, -112],
  [328, -104], [358, -97], [388, -89], [415, -82], [443, -75], [470, -68], [498, -61], [525, -54],
  [552, -47], [579, -40], [607, -34], [635, -28], [665, -23], [696, -17], [727, -12], [757, -6],
  [788, -1], [819, 4], [849, 10], [882, 16], [916, 25], [949, 37], [980, 51], [994, 57],
];

const UPPER: [number, number][] = [
  [957, 139], [942, 133], [915, 120], [889, 111], [863, 104], [834, 99], [803, 93], [772, 88],
  [742, 82], [711, 77], [680, 72], [650, 66], [618, 61], [588, 54], [558, 48], [530, 40],
  [502, 33], [475, 26], [447, 19], [420, 12], [393, 5], [365, -2], [337, -9], [307, -17],
  [275, -24], [243, -32], [212, -40], [181, -46], [151, -52], [122, -57], [91, -62], [61, -67],
  [30, -73], [-0, -78], [-31, -83], [-61, -88], [-92, -93], [-122, -98], [-151, -103], [-180, -107],
  [-209, -111], [-239, -115], [-268, -119], [-298, -123], [-330, -128], [-363, -135], [-396, -142], [-427, -149],
  [-457, -155], [-487, -160], [-517, -165], [-533, -168], [-546, -89], [-531, -87], [-501, -81], [-472, -76],
  [-443, -71], [-414, -64], [-380, -57], [-345, -49], [-310, -44], [-279, -39], [-249, -36], [-220, -32],
  [-191, -28], [-163, -24], [-135, -19], [-105, -14], [-75, -9], [-44, -4], [-14, 1], [17, 6],
  [47, 12], [78, 17], [108, 22], [137, 27], [165, 32], [194, 38], [225, 46], [256, 53],
  [288, 61], [317, 68], [346, 75], [373, 82], [400, 89], [427, 96], [455, 104], [482, 111],
  [510, 118], [539, 125], [571, 133], [604, 139], [636, 145], [666, 150], [697, 156], [728, 161],
  [759, 167], [789, 172], [820, 177], [845, 182], [865, 187], [885, 194], [909, 205], [923, 212],
];

const OUTLET: [number, number][] = [
  [-135, -140], [-124, -168], [-114, -197], [-120, -226], [-125, -255], [-131, -284], [-137, -313], [-142, -342],
  [-148, -371], [-136, -410],
];

const SPEC: FallSpec = {
  crest: LIP,
  // On the floor of the chasm, south of the middle of the lip.
  downstream: [220, -130],
  top: 0,
  bottom: -DROP,
  pool: -DROP,
  throwM: 12,
  // Foam across the floor of the 90 m chasm to the foot of the south wall.
  foamM: 74,
  spacingM: 10,
};

/** Left and right edges of a ribbon `half` metres either side of a polyline (model x, z). */
function ribbon(line: readonly [number, number][], half: number, y: number): [V3[], V3[]] {
  const left: V3[] = [];
  const right: V3[] = [];
  line.forEach(([x, z], i) => {
    const a = line[Math.max(i - 1, 0)];
    const b = line[Math.min(i + 1, line.length - 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len;
    const nz = (b[0] - a[0]) / len;
    left.push([x + nx * half, y, z + nz * half]);
    right.push([x - nx * half, y, z - nz * half]);
  });
  return [left, right];
}

/** The outlet as a closed outline for the terrain zone. */
function outline(line: readonly [number, number][], half: number): [number, number][] {
  const [l, r] = ribbon(line, half, 0);
  return [...l, ...r.reverse()].map(([x, , z]): [number, number] => [x, z]);
}

function generate(): Model {
  const model = new Model('victoria-falls', WATERFALL_PALETTE);
  const { fallingWater: curtain, ...rest } = waterfall(SPEC);
  // The water leaving the chasm south through the Boiling Pot.
  const river = new Soup().grid(ribbon(OUTLET, 26, -DROP + 0.2)).orientToward([0, 1, 0]);
  const node = model.node('falls', [220, 0, -90]);
  model.add(node, mergeParts(rest, { river }), 40);
  if (curtain) model.add(model.node('fallsCurtain', [220, 0, -90], node), { fallingWater: curtain }, 40);
  return model;
}

let built: Model | null = null;

const dimensions: PublishedDimension[] = [
  { what: 'Height of the falls (108 m)', valueM: DROP, toleranceM: 0.5, measure: { kind: 'extent', axis: 'y', node: 'fallsCurtain' }, source: WIKI },
  // The water goes over the brink at the level of the river above it (886 m above sea level in the data).
  { what: 'brink at the level of the Zambezi above the falls (elevation data)', valueM: 0, toleranceM: 0.1, measure: { kind: 'max', axis: 'y', node: 'fallsCurtain' }, source: WIKI },
  // The curtain spans the brink as fitted to the map, give or take how far the water is thrown out at its ends.
  { what: 'east-west span of the brink (OpenStreetMap chasm line)', valueM: crestSpan(SPEC, 0), toleranceM: SPEC.throwM + 2, measure: { kind: 'extent', axis: 'x', node: 'fallsCurtain' }, source: OSM_MAP },
  { what: 'north-south span of the brink (OpenStreetMap chasm line)', valueM: crestSpan(SPEC, 1), toleranceM: SPEC.throwM + 2, measure: { kind: 'extent', axis: 'z', node: 'fallsCurtain' }, source: OSM_MAP },
];

const definition: LandmarkDefinition = {
  id: 'victoria-falls',
  anchor: { latDeg: -17.9243, lonDeg: 25.8572 },
  anchorNote: 'The list coordinate, on the Zambezi about 120 m upstream of the lip; the brink is placed from OpenStreetMap relative to it.',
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
    // The river to the brink (the data dips toward both cataracts).
    { shape: { kind: 'polygon', points: UPPER }, mode: 'raise', heightMslM: UPPER_MSL, blendM: 15 },
    // The chasm, with sheer walls.
    { shape: { kind: 'polygon', points: CHASM }, mode: 'flatten', heightMslM: UPPER_MSL - DROP, blendM: 0 },
    // The outlet to the Boiling Pot, joining the Second Gorge.
    { shape: { kind: 'polygon', points: outline(OUTLET, 30) }, mode: 'flatten', heightMslM: UPPER_MSL - DROP, blendM: 20 },
  ],
  placement: {
    // On the river above the falls (the data reads 886 m there).
    samples: [
      [0, 0],
      [200, 0],
      [-200, -60],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Victoria Falls (Wikipedia): 1,708 m wide, 108 m high, the First Gorge chasm', url: WIKI },
    { label: 'OpenStreetMap: the Zambezi line along the chasm floor and the rain-forest viewpoints 1-15 on its south rim', url: OSM_MAP },
  ],
  dimensions,
};

export default definition;
