/**
 * Iguazu Falls: the falling water along the whole 2.8 km edge of the falls as OpenStreetMap maps
 * it: the Devil's Throat (Garganta del Diablo), the U-shaped chasm at the head of the falls where
 * about half the river drops 82 m; the Brazilian falls north of it on the east side of the canyon;
 * and the Argentine arc that runs from the throat 1.4 km north-west along the west side of the
 * canyon and round the San Martin basin (Rivadavia, Tres Mosqueteros, Union, Dos Mosqueteros,
 * Bernabe Mendez, Mbigua, San Martin, Adan y Eva, Bossetti). With the smooth water running to the
 * brink, the foam and spray below, and the lower river in the canyon and the basin.
 *
 * The brink of the throat is its OpenStreetMap line (way 27995445). The rest is where the
 * OpenStreetMap water areas of the river above the falls (relations 3461132 and 7937989) meet the
 * river below them (relation 94184): 2.8 km of shared edge, which is the line of falls.
 *
 * Heights: the 30 m elevation data reads the river above the falls at 175-185 m above sea level
 * and cannot hold the canyon (it reads 110-170 m in it), so terrain zones, in this order:
 *   1. flatten the throat, inside the OpenStreetMap cliff line around it (way 551980154), to 82 m
 *      below the upper river;
 *   2. flatten the river below the falls (its OpenStreetMap area, islands cut out, to 1.25 km
 *      north of the throat) to the same level, so every fall drops 82 m: one level for the whole
 *      lower river, the throat's pool, as no source gives the level below each fall (published
 *      heights along the edge are 60-82 m);
 *   3. raise the river above the falls (its areas near the falls) to the level of the brink.
 * The lower river is drawn as a water surface; above the falls the imagery shows the river.
 *
 * Model frame: heading 0 (+Z north, +X west); origin at the list coordinate, at the level of
 * the river above the falls (y 0 = 181 m above sea level in the data).
 */
import { Model } from '../../lib/model';
import { polygon } from '../../lib/primitives';
import type { V3 } from '../../lib/vec';
import type { LandmarkDefinition, PublishedDimension } from '../types';
import { brinkShapes, crestSpan, mergeParts, WATERFALL_PALETTE, waterfall, type FallSpec } from '../waterfalls';

const WIKI = 'https://en.wikipedia.org/wiki/Iguazu_Falls';
const OSM_THROAT = 'https://www.openstreetmap.org/way/27995445';
const OSM_CLIFF = 'https://www.openstreetmap.org/way/551980154';
const OSM_UPPER = 'https://www.openstreetmap.org/relation/3461132';
const OSM_UPPER_ARGENTINE = 'https://www.openstreetmap.org/relation/7937989';
const OSM_LOWER = 'https://www.openstreetmap.org/relation/94184';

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

/** The Brazilian falls north of the throat, east side of the canyon (model x, z), north to south. */
const BRAZIL: [number, number][] = [
  [34.3, 460.4], [42.3, 388.6], [45.6, 330.8], [54.7, 296], [47.7, 257.4], [30.5, 224.2], [0.3, 183.5], [-16.4, 154.6],
  [-22.8, 124.1], [-22.3, 80.7], [-41.1, 60.3], [-65.4, 52.3], [-85.8, 33.6], [-110, -2.9], [-98.2, -15.7], [-91.2, -29.1],
  [-81.5, -38.7], [-80.4, -44.1], [-88, -92.8], [-81, -97.1],
];
/** The Argentine arc from the throat north-west to the San Martin basin (model x, z). */
const ARGENTINE: [number, number][] = [
  [174.2, 149.8], [185, 176], [222.2, 146.6], [229.2, 143.9], [232.4, 144.9], [235.1, 152.4], [234.6, 156.2], [195.8, 185.7],
  [190.4, 192.6], [185.6, 215.6], [185.6, 231.2], [196.9, 250.4], [209.2, 261.7], [255.6, 271.9], [256.6, 281.5], [252.9, 287.4],
  [237.2, 293.3], [218.9, 305.1], [204.4, 335.6], [207.6, 405.2], [216.2, 442.2], [225.4, 464.7], [236.2, 479.6], [260.9, 504.8],
  [268.5, 520.4], [278.7, 556.2], [306.7, 627.5], [316.4, 641.9], [329.9, 647.3], [362.2, 650], [377.2, 648.4], [392.9, 643],
  [406.3, 632.3], [411.2, 621.6], [424.6, 564.3], [439.2, 552], [483.3, 563.7], [514, 590], [555.5, 662.8],
];
/** San Martin to Bossetti, round the west side of the San Martin basin (model x, z). */
const SAN_MARTIN: [number, number][] = [
  [579.2, 704], [666.9, 714.8], [701.4, 724.4], [748.8, 749.6], [824.2, 817.6], [858.6, 860.4], [886.1, 885.6], [916.8, 933.3],
  [932.9, 970.2], [941, 982], [941, 988.4], [936.7, 998.1], [946.4, 1008.2], [947.5, 1016.8], [943.7, 1021.1], [941.5, 1032.3],
  [953.4, 1039.8], [950.2, 1075.7],
];
/** The river below the falls to 1.25 km north of the throat, its islands cut out along zero-width slits (model x, z). */
const LOWER: [number, number][] = [
  [579.2, 704], [666.9, 714.8], [701.4, 724.4], [748.8, 749.6], [824.2, 817.6], [858.6, 860.4], [886.1, 885.6], [916.8, 933.3],
  [932.9, 970.2], [941, 982], [941, 988.4], [936.7, 998.1], [931.3, 1001.3], [924.9, 972.4], [910.3, 935.4], [880.7, 894.7],
  [867.2, 883.5], [829, 869], [790.8, 863.1], [785.4, 885.1], [792.4, 893.1], [798.9, 910.8], [810.2, 922], [824.2, 929.5],
  [837.1, 931.7], [842.5, 937.5], [840.3, 946.6], [831.7, 952], [804.8, 960.6], [784.9, 971.8], [781.1, 989], [790.8, 1014.7],
  [797.8, 1028.1], [809.1, 1040.4], [827.9, 1053.2], [848.9, 1057.5], [885.5, 1046.8], [927.5, 1027.5], [931.9, 1020], [931.3, 1001.3],
  [936.7, 998.1], [946.4, 1008.2], [947.5, 1016.8], [943.7, 1021.1], [941.5, 1032.3], [953.4, 1039.8], [950.2, 1075.7], [934.5, 1073],
  [917.9, 1079.5], [907.1, 1078.4], [892, 1084.8], [888.2, 1072], [866.7, 1064.5], [859.2, 1064.5], [855.4, 1068.8], [838.7, 1070.4],
  [806.9, 1084.8], [794, 1088], [784.3, 1070.4], [781.1, 1069.3], [777.3, 1074.7], [750.4, 1090.7], [744.5, 1092.9], [733.2, 1090.2],
  [722.9, 1100.4], [712.7, 1104.1], [675, 1105.7], [647, 1102], [629.2, 1104.1], [613.1, 1114.3], [606.1, 1126.6], [597.5, 1128.7],
  [586.7, 1136.2], [577.5, 1140], [546.3, 1142.1], [531.2, 1150.2], [510.8, 1172.1], [502.2, 1200], [505.2, 1250], [443.9, 1250],
  [430, 1182.8], [424.6, 1143.7], [402, 1070.4], [402.6, 1010.4], [331.5, 836.3], [214.1, 633.9], [195.8, 592.6], [160.8, 543.9],
  [135.5, 522.5], [142.5, 513.4], [148.9, 518.8], [157.6, 515.5], [165.1, 507], [159.7, 491.4], [151.1, 482.9], [139.2, 489.8],
  [143, 502.1], [142.5, 513.4], [135.5, 522.5], [112.3, 507], [34.3, 460.4], [42.3, 388.6], [52.6, 399.3], [55.8, 403.6],
  [79, 412.7], [86, 410], [96.2, 392.9], [119.3, 373.6], [96.2, 328.1], [85.4, 318.5], [79.5, 319], [73, 335.1],
  [66, 367.7], [52.6, 399.3], [42.3, 388.6], [45.6, 330.8], [54.7, 296], [47.7, 257.4], [30.5, 224.2], [0.3, 183.5],
  [-16.4, 154.6], [-22.8, 124.1], [-22.3, 80.7], [-41.1, 60.3], [-65.4, 52.3], [-85.8, 33.6], [-110, -2.9], [-98.2, -15.7],
  [-91.2, -29.1], [-81.5, -38.7], [-80.4, -44.1], [-88, -92.8], [-81, -97.1], [-64.8, -98.7], [-54.6, -91.8], [-50.8, -82.7],
  [-36.8, -70.3], [-32, -68.7], [1.9, -75.7], [26.2, -67.1], [35.3, -66.6], [67.6, -78.9], [70.9, -75.7], [71.4, -54.3],
  [67.6, -44.6], [58.5, -42.5], [53.1, -36.6], [53.6, -28], [66.6, -13.6], [80.6, -5.5], [101, 22.9], [109.1, 26.6],
  [120.4, 51.2], [139.8, 127.3], [152.7, 141.7], [154.9, 147.1], [174.2, 149.8], [185, 176], [222.2, 146.6], [229.2, 143.9],
  [232.4, 144.9], [234.6, 156.2], [195.8, 185.7], [190.4, 192.6], [185.6, 215.6], [185.6, 231.2], [196.9, 250.4], [209.2, 261.7],
  [255.6, 271.9], [256.6, 281.5], [252.9, 287.4], [237.2, 293.3], [218.9, 305.1], [204.4, 335.6], [207.6, 405.2], [216.2, 442.2],
  [225.4, 464.7], [236.2, 479.6], [260.9, 504.8], [268.5, 520.4], [278.7, 556.2], [306.7, 627.5], [316.4, 641.9], [329.9, 647.3],
  [362.2, 650], [377.2, 648.4], [392.9, 643], [406.3, 632.3], [411.2, 621.6], [424.6, 564.3], [439.2, 552], [483.3, 563.7],
  [514, 590], [555.5, 662.8], [528, 643.5], [501.1, 638.7], [485.5, 645.7], [455.3, 673.5], [437, 706.2], [430, 726.5],
  [423, 781.2], [427.9, 834.7], [430, 898.5], [443.5, 927.4], [445.1, 949.3], [448.9, 961.6], [460.7, 973.4], [480.1, 984.7],
  [503.8, 991.6], [549.5, 992.2], [699.2, 975.6], [712.2, 970.2], [723.5, 961.1], [733.7, 948.3], [737.5, 940.2], [735.9, 933.8],
  [725.1, 917.7], [707.9, 904.3], [705.2, 885.1], [706.2, 876.5], [710.5, 868.5], [717, 859.9], [729.4, 849.7], [729.9, 831.5],
  [725.1, 823.5], [714.3, 817], [705.2, 805.3], [701.4, 784.4], [687.9, 775.3], [669.1, 748.5], [656.7, 743.7], [634.6, 739.9],
  [598.5, 739.9], [590.5, 735.6], [582.9, 719.6],
];
/** The river above the falls near them (relation 3461132 within 450 m east, 1150 m west, 450 m south of the origin). */
const UPPER: [number, number][] = [
  [930, -450], [937.8, -402.4], [939.9, -334.3], [938.9, -243.3], [943.2, -179], [942.6, -154.9], [939.9, -135.1], [927, -114.8],
  [919.5, -96], [910.9, -73], [900.6, -33.9], [900.1, -11.4], [909.8, 35.7], [918.4, 48.5], [949.1, 53.9], [957.7, 57.1],
  [960.9, 61.4], [998.1, 176], [1011, 203.8], [1024.5, 225.3], [1121.9, 301.3], [1150, 346.1], [1150, 854.5], [1139.2, 888.8],
  [1113.3, 931.7], [1087.5, 1002.9], [1067.5, 1048.4], [1053, 1058], [1028.2, 1060.7], [995.9, 1055.4], [950.2, 1075.7], [953.4, 1039.8],
  [941.5, 1032.3], [943.7, 1021.1], [947.5, 1016.8], [946.4, 1008.2], [936.7, 998.1], [941, 988.4], [941, 982], [932.9, 970.2],
  [916.8, 933.3], [886.1, 885.6], [858.6, 860.4], [824.2, 817.6], [748.8, 749.6], [701.4, 724.4], [666.9, 714.8], [579.2, 704],
  [514, 590], [483.3, 563.7], [439.2, 552], [447.8, 535.4], [462.9, 480.2], [463.4, 461.4], [456.9, 439.5], [455.3, 419.1],
  [458.6, 411.1], [465, 409.5], [470.4, 411.1], [481.2, 424], [488.2, 421.8], [490.9, 418.1], [489.8, 409.5], [464.5, 335.6],
  [446.2, 308.8], [434.9, 302.9], [424.1, 304.5], [399.9, 320.1], [394.5, 318.5], [392.3, 312], [393.4, 285.2], [390.7, 274],
  [386.9, 264.4], [378.9, 259.6], [335.8, 259], [315.9, 249.9], [301.9, 251], [287.9, 255.3], [262, 282], [252.9, 287.4],
  [256.6, 281.5], [255.6, 271.9], [209.2, 261.7], [196.9, 250.4], [185.6, 231.2], [185.6, 215.6], [190.4, 192.6], [195.8, 185.7],
  [234.6, 156.2], [232.4, 144.9], [229.2, 143.9], [222.2, 146.6], [185, 176], [174.2, 149.8], [154.9, 147.1], [152.7, 141.7],
  [139.8, 127.3], [120.4, 51.2], [109.1, 26.6], [101, 22.9], [80.6, -5.5], [66.6, -13.6], [53.6, -28], [53.1, -36.6],
  [58.5, -42.5], [67.6, -44.6], [71.4, -54.3], [70.9, -75.7], [67.6, -78.9], [35.3, -66.6], [26.2, -67.1], [1.9, -75.7],
  [-32, -68.7], [-36.8, -70.3], [-50.8, -82.7], [-54.6, -91.8], [-64.8, -98.7], [-81, -97.1], [-88, -92.8], [-80.4, -44.1],
  [-81.5, -38.7], [-91.2, -29.1], [-98.2, -15.7], [-110, -2.9], [-85.8, 33.6], [-65.4, 52.3], [-41.1, 60.3], [-22.3, 80.7],
  [-22.8, 124.1], [-16.4, 154.6], [0.3, 183.5], [30.5, 224.2], [47.7, 257.4], [54.7, 296], [45.6, 330.8], [42.3, 388.6],
  [34.3, 460.4], [-4.5, 447.5], [-63.2, 422.9], [-96, 402], [-123, 379], [-139.1, 355.4], [-156.4, 339.3], [-175.2, 327],
  [-235.5, 308.3], [-274.8, 278.8], [-289.9, 271.3], [-349.7, 266], [-399.7, 264.9], [-425.6, 271.9], [-450, 283.8], [-450, -450],
];
/** The arm of the river above the Argentine falls (relation 7937989). */
const UPPER_ARGENTINE: [number, number][] = [
  [439.2, 552], [424.6, 564.3], [411.2, 621.6], [406.3, 632.3], [392.9, 643], [362.2, 650], [329.9, 647.3], [316.4, 641.9],
  [306.7, 627.5], [265.2, 513.4], [260.9, 504.8], [225.4, 464.7], [216.2, 442.2], [207.6, 405.2], [204.4, 352.7], [204.4, 335.6],
  [218.9, 305.1], [262, 282], [287.9, 255.3], [315.9, 249.9], [335.8, 259], [378.9, 259.6], [386.9, 264.4], [390.7, 274],
  [394.5, 318.5], [399.9, 320.1], [424.1, 304.5], [434.9, 302.9], [446.2, 308.8], [464.5, 335.6], [490.9, 418.1], [481.2, 424],
  [470.4, 411.1], [465, 409.5], [458.6, 411.1], [455.3, 419.1], [456.9, 439.5], [463.4, 461.4], [462.9, 480.2], [447.8, 535.4],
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

const THROAT_SPEC: FallSpec = {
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

/** The other falls: the same drop, the water thrown out a little less. */
function fall(crest: [number, number][], downstream: [number, number]): FallSpec {
  return { crest, downstream, top: 0, bottom: -DROP, pool: -DROP, throwM: 15, foamM: 40, approachM: 30, spacingM: 8 };
}
// Each toward the canyon (or the basin) it falls into.
const BRAZIL_SPEC = fall(BRAZIL, [113, 261]);
const ARGENTINE_SPEC = fall(ARGENTINE, [230, 600]);
const SAN_MARTIN_SPEC = fall(SAN_MARTIN, [700, 900]);

function generate(): Model {
  const model = new Model('iguazu-falls', WATERFALL_PALETTE);
  const { fallingWater: curtain, ...rest } = waterfall(THROAT_SPEC);
  const node = model.node('throat', [20, 0, 60]);
  model.add(node, rest, 40);
  if (curtain) model.add(model.node('throatCurtain', [20, 0, 60], node), { fallingWater: curtain }, 40);

  const { fallingWater: brazilCurtain, ...brazil } = waterfall(BRAZIL_SPEC);
  const { fallingWater: argentineCurtain, ...argentine } = waterfall(ARGENTINE_SPEC);
  const { fallingWater: sanMartinCurtain, ...sanMartin } = waterfall(SAN_MARTIN_SPEC);
  // The river below the falls, a hand's breadth above the flattened ground.
  const river = polygon(
    LOWER.map(([x, z]): V3 => [x, -DROP + 0.1, z]),
    [0, 1, 0],
  );
  const arc = model.node('arc', [400, 0, 600]);
  model.add(arc, mergeParts(brazil, argentine, sanMartin, { river }), 40);
  if (brazilCurtain) model.add(model.node('brazilianCurtain', [0, 0, 200], arc), { fallingWater: brazilCurtain }, 40);
  if (argentineCurtain) model.add(model.node('argentineCurtain', [350, 0, 400], arc), { fallingWater: argentineCurtain }, 40);
  if (sanMartinCurtain) model.add(model.node('sanMartinCurtain', [760, 0, 890], arc), { fallingWater: sanMartinCurtain }, 40);
  return model;
}

let built: Model | null = null;

/** A curtain spans its brink as mapped, give or take how far the water is thrown out at its ends and bends. */
function spans(what: string, spec: FallSpec, node: string, source: string): PublishedDimension[] {
  return ([0, 1] as const).map((axis) => ({
    what: `${what}: ${axis === 0 ? 'east-west' : 'north-south'} span of the brink as mapped (OpenStreetMap)`,
    valueM: Math.round(crestSpan(spec, axis) * 10) / 10,
    toleranceM: spec.throwM + 2,
    measure: { kind: 'extent', axis: axis === 0 ? 'x' : 'z', node },
    source,
  }));
}

const dimensions: PublishedDimension[] = [
  { what: "Devil's Throat: height of the fall (82 m)", valueM: DROP, toleranceM: 0.5, measure: { kind: 'extent', axis: 'y', node: 'throatCurtain' }, source: WIKI },
  // The water goes over the brink at the level of the river above it (181 m above sea level in the data).
  { what: 'brink at the level of the river above the falls (elevation data)', valueM: 0, toleranceM: 0.1, measure: { kind: 'max', axis: 'y', node: 'throatCurtain' }, source: WIKI },
  ...spans("Devil's Throat", THROAT_SPEC, 'throatCurtain', OSM_THROAT),
  ...spans('Argentine arc, throat to the San Martin basin', ARGENTINE_SPEC, 'argentineCurtain', OSM_LOWER),
  ...spans('San Martin to Bossetti', SAN_MARTIN_SPEC, 'sanMartinCurtain', OSM_LOWER),
  ...spans('Brazilian falls north of the throat', BRAZIL_SPEC, 'brazilianCurtain', OSM_LOWER),
];

const definition: LandmarkDefinition = {
  id: 'iguazu-falls',
  anchor: { latDeg: -25.6953, lonDeg: -54.4367 },
  anchorNote: "The list coordinate, at the Devil's Throat; the brinks are placed from their OpenStreetMap lines relative to it.",
  headingDeg: 0,
  headingNote: 'No axis: +Z is north. The brinks are drawn as mapped.',
  build: () => {
    built ??= generate();
    return built;
  },
  // The water and spray have none; the rock lip at each brink does.
  collision: [THROAT_SPEC, BRAZIL_SPEC, ARGENTINE_SPEC, SAN_MARTIN_SPEC].flatMap((spec) => brinkShapes(spec)),
  exclusion: [],
  terrain: [
    { shape: { kind: 'polygon', points: CLIFF }, mode: 'flatten', heightMslM: UPPER_MSL - DROP, blendM: 25 },
    // The river below the falls; its banks and islands blend in, the brinks are cut sharp by the next two zones.
    { shape: { kind: 'polygon', points: LOWER }, mode: 'flatten', heightMslM: UPPER_MSL - DROP, blendM: 25 },
    { shape: { kind: 'polygon', points: UPPER }, mode: 'raise', heightMslM: UPPER_MSL, blendM: 0 },
    { shape: { kind: 'polygon', points: UPPER_ARGENTINE }, mode: 'raise', heightMslM: UPPER_MSL, blendM: 0 },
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
    { label: "Iguazu Falls (Wikipedia): 2.7 km of falls, 60-82 m high; the Devil's Throat, U-shaped, 82 m high, 150 m wide and 700 m long", url: WIKI },
    { label: "OpenStreetMap: the Devil's Throat brink (cliff line)", url: OSM_THROAT },
    { label: 'OpenStreetMap: the cliff around the throat', url: OSM_CLIFF },
    { label: 'OpenStreetMap: the river above the falls (water area)', url: OSM_UPPER },
    { label: 'OpenStreetMap: the arm of the river above the Argentine falls (water area)', url: OSM_UPPER_ARGENTINE },
    { label: 'OpenStreetMap: the river below the falls and the San Martin basin (water area); its edge with the areas above is the line of falls', url: OSM_LOWER },
  ],
  dimensions,
};

export default definition;
