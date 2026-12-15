/**
 * The Forbidden City, Beijing (1406-1420): the walled palace of the Ming and Qing emperors,
 * 961 m by 753 m inside its moat. Modelled: the city wall with its four corner towers and its
 * gates (the U-shaped Meridian Gate with its five pavilions, the Gate of Divine Might, the East
 * and West Glorious Gates), the moat, and the buildings of the central axis: the Gate of Supreme
 * Harmony, the three-tier marble terrace with the Halls of Supreme, Central and Preserving
 * Harmony, the Gate of Heavenly Purity and the three halls of the inner court on their terrace.
 * The other palace buildings are left to OpenStreetMap.
 *
 * Model frame: +Z along the central axis toward the north (true bearing 357.9 degrees, as the
 * city is laid out); +X is west. Origin on the axis at the list coordinate. Positions and
 * outlines are OpenStreetMap's, converted to this frame.
 */
import { Model } from '../../lib/model';
import { extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { offsetRing, type XZ } from '../architecture';
import { appendHall, finishHall, hall, hallParts, type HallDraft, type HallParts } from '../chinese';
import type { CollisionShape, LandmarkDefinition, LandmarkExclusion, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  red: { color: '#9a2b20', metallic: 0, roughness: 0.75 },
  wall: { color: '#8c3a2c', metallic: 0, roughness: 0.85 },
  band: { color: '#2f6460', metallic: 0, roughness: 0.7 },
  tile: { color: '#d9a32e', metallic: 0.1, roughness: 0.45 },
  ridge: { color: '#b8862a', metallic: 0.1, roughness: 0.5 },
  gold: { color: '#d8b24a', metallic: 0.5, roughness: 0.35 },
  marble: { color: '#e9e6de', metallic: 0, roughness: 0.6 },
  brick: { color: '#8f8b84', metallic: 0, roughness: 0.9 },
  gate: { color: '#2b1d19', metallic: 0, roughness: 0.9 },
  water: { color: '#3f5f5b', metallic: 0.1, roughness: 0.12 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Forbidden_City';
const ZH_TAIHE = 'https://zh.wikipedia.org/wiki/太和殿';
const ZH_BAOHE = 'https://zh.wikipedia.org/wiki/保和殿';
const ZH_ZHONGHE = 'https://zh.wikipedia.org/wiki/中和殿';
const ZH_TAIHEMEN = 'https://zh.wikipedia.org/wiki/太和门';
const ZH_SHENWU = 'https://zh.wikipedia.org/wiki/神武门';
const ZH_GUGONG = 'https://zh.wikipedia.org/wiki/北京故宫';
const WUMEN = 'https://www.travelchinaguide.com/attraction/beijing/forbidden/meridan_gate.htm';
const CORNER = 'https://www.visitbeijing.com.cn/article/47QkJJZ4Zls';
const OSM = 'https://www.openstreetmap.org/relation/9511883';

/** The outer faces of the city wall at its corners (OpenStreetMap barrier=city_wall). */
const NW: XZ = [373.0, 414.9];
const NE: XZ = [-376.9, 422.3];
const SE: XZ = [-377.0, -540.8];
const SW: XZ = [373.9, -548.7];
const WALL_OUTLINE: XZ[] = [NW, NE, SE, SW];
/** Walkway of the wall (7.9 m, Wikipedia) and the top of its crenellated parapet (9.9 m, Chinese Wikipedia). */
const WALKWAY = 7.9;
const PARAPET = 9.9;
const WALL_BASE = 8.62;
const WALL_TOP = 6.66;

/** The three tiers of the marble terrace (8.13 m in all), from OpenStreetMap's outlines. */
const TERRACE = 8.13;
const TIER_1: XZ[] = [
  [66.4, -165.1],
  [66.4, -173.5],
  [68.0, -173.5],
  [68.1, -193.0],
  [44.5, -193.4],
  [44.9, -228.2],
  [-43.2, -229.2],
  [-43.6, -192.6],
  [-64.9, -192.8],
  [-65.3, -174.0],
  [-63.7, -174.0],
  [-63.8, -164.0],
  [-63.9, -156.4],
  [-65.5, -156.4],
  [-65.8, -109.8],
  [-34.5, -109.2],
  [-35.0, -80.0],
  [-64.4, -80.3],
  [-64.9, -38.1],
  [-63.1, -38.1],
  [-63.3, -20.5],
  [-64.9, -20.5],
  [-65.1, 0.0],
  [67.0, 1.5],
  [67.3, -21.2],
  [65.7, -21.2],
  [66.0, -38.8],
  [67.6, -38.8],
  [68.3, -80.4],
  [36.9, -80.7],
  [38.0, -109.8],
  [66.6, -109.4],
  [67.9, -153.9],
  [67.9, -155.9],
  [66.3, -155.9],
];
const TIER_2: XZ[] = [
  [58.9, -165.1],
  [59.1, -187.7],
  [38.1, -187.9],
  [38.4, -218.9],
  [-38.2, -219.9],
  [-38.5, -187.2],
  [-58.7, -187.3],
  [-58.9, -163.9],
  [-59.4, -116.0],
  [-27.0, -115.5],
  [-27.4, -75.0],
  [-57.8, -75.4],
  [-58.4, -29.6],
  [-58.6, -7.0],
  [58.4, -5.7],
  [58.6, -29.5],
  [59.2, -74.8],
  [28.4, -75.1],
  [28.8, -115.8],
  [58.4, -115.5],
];
const TIER_3: XZ[] = [
  [53.0, -165.2],
  [53.3, -180.4],
  [32.4, -180.6],
  [32.8, -211.7],
  [-32.6, -212.5],
  [-33.0, -181.5],
  [-53.7, -181.7],
  [-53.9, -163.8],
  [-54.4, -121.2],
  [-21.4, -120.8],
  [-21.9, -70.2],
  [-53.0, -70.5],
  [-53.6, -29.5],
  [-53.8, -12.5],
  [53.1, -11.0],
  [53.8, -29.6],
  [54.1, -69.8],
  [22.2, -70.1],
  [22.7, -120.9],
  [52.5, -120.6],
];
/** Convex pieces of the tiers (south block, waist, north block) for collision. */
const TIER_PIECES: [XZ[], number][] = [
  [rect(-65, 68, -229.2, -156), TERRACE / 3],
  [rect(-35, 37.5, -156, -80.3), TERRACE / 3],
  [rect(-65, 67.5, -80.3, 1.5), TERRACE / 3],
  [rect(-58.8, 59.1, -219.9, -115.8), (2 * TERRACE) / 3],
  [rect(-27.2, 28.6, -115.8, -75), (2 * TERRACE) / 3],
  [rect(-58.4, 59.2, -75, -5.7), (2 * TERRACE) / 3],
  [rect(-53.9, 53.3, -212.5, -121), TERRACE],
  [rect(-21.7, 22.5, -121, -70), TERRACE],
  [rect(-53.6, 54.1, -70, -11), TERRACE],
];

/** The U-shaped platform of the Meridian Gate (OpenStreetMap), 12 m high. */
const WUMEN_PLATFORM: XZ[] = [
  [-63.7, -519.9],
  [-69.5, -519.9],
  [-69.5, -529.4],
  [-97.3, -529.5],
  [-97.1, -543.2],
  [-63.2, -543.4],
  [-62.6, -626.9],
  [-38.8, -626.7],
  [-39.4, -546.6],
  [40.7, -545.8],
  [41.4, -626.0],
  [62.3, -625.8],
  [61.6, -544.7],
  [93.0, -545.2],
  [93.0, -531.6],
  [69.7, -531.6],
  [69.3, -518.4],
];
const WUMEN_HIGH = 12;
const WUMEN_TOP = 37.95;
const WUMEN_X = 0.4;
const CORNER_TOP = 27.5;

function rect(x0: number, x1: number, z0: number, z1: number): XZ[] {
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
}

function add(parts: Parts, m: Mat, soup: Soup): void {
  const s = parts[m];
  if (s) s.append(soup);
  else parts[m] = soup;
}

function fromHall(h: HallParts, parts: Parts = {}): Parts {
  add(parts, 'red', h.red);
  add(parts, 'band', h.band);
  add(parts, 'tile', h.tile);
  add(parts, 'ridge', h.ridge);
  add(parts, 'gold', h.gold);
  return parts;
}

/** A dark gateway (rectangle under a round arch) on a face of constant z, facing `facing` (+1 or -1). */
function gatewayZ(x: number, z: number, facing: number, width: number, spring: number, n = 6): Soup {
  const r = width / 2;
  const pts: V3[] = [
    [x - r, 0.05, z],
    [x + r, 0.05, z],
  ];
  for (let i = 0; i <= n; i++) {
    const a = (Math.PI * i) / n;
    pts.push([x + r * Math.cos(a), spring + r * Math.sin(a), z]);
  }
  const s = new Soup();
  const c: V3 = [x, spring * 0.6, z];
  for (let i = 0; i < pts.length; i++) s.tri(c, pts[i], pts[(i + 1) % pts.length]);
  return s.orientToward([0, 0, facing]).translate([0, 0, 0.08 * facing]);
}

/** Same on a face of constant x. */
function gatewayX(x: number, z: number, facing: number, width: number, spring: number): Soup {
  return gatewayZ(0, 0, 1, width, spring)
    .rotate([0, 1, 0], (facing * Math.PI) / 2)
    .translate([x, 0, z]);
}

function walls(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const batter = (WALL_BASE - WALL_TOP) / 2;
  const outerTop = offsetRing(WALL_OUTLINE, -batter);
  const innerTop = offsetRing(WALL_OUTLINE, -batter - WALL_TOP);
  const innerBase = offsetRing(WALL_OUTLINE, -WALL_BASE);
  const rings: V3[][] = [
    WALL_OUTLINE.map(([x, z]): V3 => [x, -1, z]),
    outerTop.map(([x, z]): V3 => [x, WALKWAY, z]),
    innerTop.map(([x, z]): V3 => [x, WALKWAY, z]),
    innerBase.map(([x, z]): V3 => [x, -1, z]),
  ];
  const body = new Soup();
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      body.quad(rings[i][j], rings[i + 1][j], rings[i + 1][k], rings[i][k]);
    }
  }
  // Wound for an outline that is clockwise seen from above; turn the faces outward of the solid.
  if (body.signedVolume() < 0) body.flip();
  add(p, 'wall', body);
  // Walkway paving, the crenellated parapet on the outer edge and the low parapet inside.
  add(p, 'brick', extrude(outerTop, WALKWAY - 0.3, WALKWAY, [innerTop]));
  add(p, 'brick', extrude(outerTop, WALKWAY, PARAPET, [offsetRing(outerTop, -0.7)]));
  add(p, 'brick', extrude(offsetRing(innerTop, 0.5), WALKWAY, WALKWAY + 1.1, [innerTop]));
  for (let j = 0; j < 4; j++) {
    const a = WALL_OUTLINE[j];
    const b = WALL_OUTLINE[(j + 1) % 4];
    const ai = innerBase[j];
    const bi = innerBase[(j + 1) % 4];
    shapes.push({ kind: 'prism', outline: [a, b, bi, ai], bottom: -1, top: WALKWAY });
  }
  return p;
}

/** Corner of the wall seen from inside: the outer corner, and the two directions along the walls. */
function corner(i: number): { o: XZ; u: XZ; v: XZ } {
  const o = WALL_OUTLINE[i];
  const next = WALL_OUTLINE[(i + 1) % 4];
  const prev = WALL_OUTLINE[(i + 3) % 4];
  const unit = (a: XZ, b: XZ): XZ => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  return { o, u: unit(o, next), v: unit(o, prev) };
}

/** A corner tower (jiaolou): on a widened corner of the wall, a cross-shaped pavilion with three tiers of eaves. */
function cornerTowers(shapes: CollisionShape[]): Parts {
  const parts: Parts = {};
  for (let i = 0; i < 4; i++) {
    const { o, u, v } = corner(i);
    const at = (a: number, b: number): XZ => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b];
    const pad = [at(0, 0), at(28, 0), at(28, 28), at(0, 28)];
    add(parts, 'wall', extrude(pad, -1, WALKWAY));
    add(parts, 'brick', extrude(offsetRing(pad, -0.4), WALKWAY, PARAPET - 0.9));
    shapes.push({ kind: 'prism', outline: pad, bottom: -1, top: WALKWAY });
    const [cx, cz] = at(11.2, 11.2);
    const base = PARAPET - 0.9;
    add(parts, 'marble', extrude([at(3.6, 3.6), at(18.8, 3.6), at(18.8, 18.8), at(3.6, 18.8)], base, base + 1.1));
    const floor = base + 1.1;
    const h = hallParts();
    // The square body with a skirt eave all round, then two tiers of crossing hip-and-gable roofs
    // (the gables of the projecting bays and of the crossing), and the gilt finial at the top.
    appendHall(
      h,
      hall(
        {
          x: cx,
          z: cz,
          base: floor,
          walls: { hw: 5.4, hd: 5.4, top: floor + 5.6 },
          bays: 3,
          lower: { eave: { hw: 8.4, hd: 8.4, y: floor + 4.6 }, storey: { hw: 4.6, hd: 4.6, top: floor + 8.8 } },
          roof: { kind: 'hipGable', eave: { hw: 7.8, hd: 5.6, y: floor + 8.6 }, top: floor + 13.4, gableAt: 0.4 },
        },
        shapes,
      ),
    );
    const crossing = (alongZ: boolean, y0: number, walls: { hw: number; hd: number }, eave: { hw: number; hd: number; y: number }, top: number, g: number) =>
      hall({ x: cx, z: cz, alongZ, base: y0, walls: { ...walls, top: eave.y + 0.2 }, roof: { kind: 'hipGable', eave, top, gableAt: g } }, shapes);
    appendHall(h, crossing(true, floor + 7, { hw: 4.0, hd: 3.2 }, { hw: 7.8, hd: 5.6, y: floor + 8.6 }, floor + 13.4, 0.4));
    for (const alongZ of [false, true]) {
      appendHall(h, crossing(alongZ, floor + 10, { hw: 3.4, hd: 2.4 }, { hw: 5.4, hd: 3.8, y: floor + 12.6 }, floor + 16.0, 0.45));
    }
    add(parts, 'gold', tube([cx, floor + 16.2, cz], [cx, CORNER_TOP, cz], 0.4, 0.1, { segments: 6, capStart: false }));
    fromHall(h, parts);
  }
  return parts;
}

/** The moat (OpenStreetMap water outline), its surface just above the ground the terrain gives. */
const MOAT: XZ[] = [
  [-398.9, -430.8],
  [-393.9, 442.8],
  [398.5, 436.9],
  [397.0, -391.5],
  [398.0, -570.3],
  [96.3, -564.6],
  [95.9, -617.1],
  [443.9, -622.1],
  [443.4, -391.6],
  [449.5, 478.9],
  [444.6, 486.6],
  [-444.7, 494.6],
  [-450.5, -610.1],
  [-442.6, -616.9],
  [-102.8, -612.8],
  [-92.8, -615.6],
  [-91.7, -562.1],
  [-395.6, -561.5],
];

function moat(): Parts {
  return { water: extrude(MOAT, 0.05, 0.3) };
}

function terrace(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const tiers = [TIER_1, TIER_2, TIER_3];
  tiers.forEach((outline, i) => {
    const top = (TERRACE * (i + 1)) / 3;
    add(p, 'marble', extrude(outline, i === 0 ? -1 : top - TERRACE / 3 - 0.1, top));
    // Balustrade along the edge of each tier.
    const rail = offsetRing(outline, -0.25);
    add(p, 'marble', extrude(rail, top, top + 1.1, [offsetRing(rail, -0.35)]));
  });
  // The stairs up the south front, from the courtyard to the top tier.
  const stairs = new Soup();
  const x0 = -12.2;
  const x1 = 13.0;
  const zFoot = -243.8;
  const zHead = -212.4;
  const foot = (x: number): V3 => [x, 0, zFoot];
  const head = (x: number): V3 => [x, TERRACE, zHead];
  stairs.quad(foot(x1), foot(x0), head(x0), head(x1));
  stairs.quad([x0, 0, zHead], head(x0), foot(x0), [x0, 0, zFoot]);
  stairs.quad([x1, 0, zFoot], foot(x1), head(x1), [x1, 0, zHead]);
  stairs.orientToward([0, 1, -1]);
  add(p, 'marble', stairs);
  for (const [outline, top] of TIER_PIECES) shapes.push({ kind: 'prism', outline, bottom: -1, top });
  shapes.push({
    kind: 'prism',
    outline: rect(x0, x1, zFoot, zHead),
    bottom: -1,
    top: TERRACE / 2,
  });
  return p;
}

interface Building {
  node: string;
  /** Highest point: published where the comment gives a figure, otherwise estimated from photographs and OpenStreetMap. */
  overall: number;
  draft: HallDraft;
}

/** Halls on the central axis, from OpenStreetMap outlines and published heights. */
const AXIS_HALLS: Building[] = [
  {
    // Gate of Supreme Harmony: 23.8 m, double-eaved hip-and-gable roof.
    node: 'taihemen',
    overall: 23.8,
    draft: {
      x: 1.1,
      z: -367.7,
      base: 3.4,
      walls: { hw: 24.1, hd: 10.3, top: 11.8 },
      bays: 9,
      lower: { eave: { hw: 27.4, hd: 13.3, y: 11.0 }, storey: { hw: 20.6, hd: 6.8, top: 15.2 } },
      roof: { kind: 'hipGable', eave: { hw: 24.4, hd: 10.4, y: 14.6 }, gableAt: 0.42 },
      ridges: true,
    },
  },
  {
    // Hall of Supreme Harmony: 63.96 x 37 m, 26.92 m above the terrace, 35.05 m in all; double-eaved hip roof.
    node: 'taihedian',
    overall: 35.05,
    draft: {
      x: -0.2,
      z: -152.8,
      base: TERRACE,
      walls: { hw: 31.15, hd: 17.7, top: 18.2 },
      bays: 11,
      lower: { eave: { hw: 33.65, hd: 20.15, y: 16.9 }, storey: { hw: 27.0, hd: 13.2, top: 23.4 } },
      roof: { kind: 'hip', eave: { hw: 30.6, hd: 16.9, y: 22.7 }, ridgeHalf: 17.5 },
      ridges: true,
    },
  },
  {
    // Hall of Central Harmony: 29 m, single-eaved pyramidal roof with a gilt finial.
    node: 'zhonghedian',
    overall: 29,
    draft: {
      x: -0.6,
      z: -88.4,
      base: TERRACE,
      walls: { hw: 11.3, hd: 11.25, top: 16.4 },
      bays: 3,
      roof: { kind: 'pyramid', eave: { hw: 13.3, hd: 13.3, y: 15.9 } },
    },
  },
  {
    // Hall of Preserving Harmony: 29.5 m, double-eaved hip-and-gable roof.
    node: 'baohedian',
    overall: 29.5,
    draft: {
      x: -1.0,
      z: -29.5,
      base: TERRACE,
      walls: { hw: 21.9, hd: 9.4, top: 16.2 },
      bays: 9,
      lower: { eave: { hw: 26.4, hd: 13.9, y: 15.0 }, storey: { hw: 20.3, hd: 7.9, top: 20.2 } },
      roof: { kind: 'hipGable', eave: { hw: 24.4, hd: 11.6, y: 19.4 }, gableAt: 0.42 },
      ridges: true,
    },
  },
  {
    // Gate of Heavenly Purity: single-eaved hip-and-gable roof on a marble base.
    node: 'qianqingmen',
    overall: 16,
    draft: {
      x: 0.7,
      z: 64.1,
      base: 1.5,
      walls: { hw: 14.6, hd: 7.6, top: 9.3 },
      bays: 5,
      roof: { kind: 'hipGable', eave: { hw: 17.4, hd: 10.2, y: 8.8 }, gableAt: 0.42 },
      ridges: true,
    },
  },
  {
    // Palace of Heavenly Purity: double-eaved hip roof.
    node: 'qianqinggong',
    overall: 24,
    draft: {
      x: 0.8,
      z: 164.4,
      base: 2.6,
      walls: { hw: 22.4, hd: 11.6, top: 11.2 },
      bays: 9,
      lower: { eave: { hw: 25.75, hd: 14.1, y: 10.2 }, storey: { hw: 20.5, hd: 9.7, top: 15.6 } },
      roof: { kind: 'hip', eave: { hw: 23.6, hd: 12.6, y: 15.0 }, ridgeHalf: 13 },
      ridges: true,
    },
  },
  {
    // Hall of Union: single-eaved pyramidal roof with a gilt finial.
    node: 'jiaotaidian',
    overall: 17.6,
    draft: {
      x: 1.2,
      z: 201.6,
      base: 2.6,
      walls: { hw: 8.35, hd: 8.5, top: 9.4 },
      bays: 3,
      roof: { kind: 'pyramid', eave: { hw: 10.9, hd: 10.9, y: 8.9 } },
    },
  },
  {
    // Palace of Earthly Tranquility: double-eaved hip roof.
    node: 'kunninggong',
    overall: 22,
    draft: {
      x: 0.3,
      z: 233.7,
      base: 2.6,
      walls: { hw: 19.9, hd: 7.0, top: 10.4 },
      bays: 9,
      lower: { eave: { hw: 25.0, hd: 12.1, y: 9.6 }, storey: { hw: 19.0, hd: 6.2, top: 14.0 } },
      roof: { kind: 'hip', eave: { hw: 22.5, hd: 9.5, y: 13.6 }, ridgeHalf: 14 },
      ridges: true,
    },
  },
];

/** Platforms of the gates on the axis and of the inner court (marble), with the causeway between them. */
const INNER_TERRACE: XZ[] = [
  [-22.1, 128.8],
  [24.6, 128.8],
  [24.4, 149.4],
  [29.1, 149.4],
  [29.1, 181.8],
  [13.6, 181.8],
  [13.3, 219.8],
  [28.6, 219.8],
  [28.6, 247.6],
  [-26.7, 247.6],
  [-26.7, 219.3],
  [-11.6, 219.3],
  [-11.2, 181.8],
  [-27.4, 181.8],
  [-27.4, 148.8],
  [-22.2, 148.8],
];
const INNER_PIECES: XZ[][] = [rect(-22.2, 24.6, 128.8, 149.4), rect(-27.4, 29.1, 148.8, 181.8), rect(-11.6, 13.6, 181.8, 219.8), rect(-26.7, 28.6, 219.3, 247.6)];

function platforms(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const marble = (outline: XZ[], top: number) => {
    add(p, 'marble', extrude(outline, -1, top));
    shapes.push({ kind: 'prism', outline, bottom: -1, top });
  };
  marble(rect(-27.4, 28.9, -382.9, -353.0), 3.4);
  marble(rect(-17.4, 19.6, 53.8, 74.4), 1.5);
  marble(rect(-3.2, 5.8, 74.4, 128.8), 1.4);
  add(p, 'marble', extrude(INNER_TERRACE, -1, 2.6));
  add(p, 'marble', extrude(offsetRing(INNER_TERRACE, -0.2), 2.6, 3.5, [offsetRing(INNER_TERRACE, -0.5)]));
  for (const outline of INNER_PIECES) shapes.push({ kind: 'prism', outline, bottom: -1, top: 2.6 });
  return p;
}

/** The Meridian Gate: the U-shaped platform, the nine-bay hall, the bell and drum pavilions, the wings and their four pavilions. */
function wumen(shapes: CollisionShape[]): { platform: Parts; hall: Parts } {
  const platform: Parts = {};
  add(platform, 'wall', extrude(WUMEN_PLATFORM, -1, WUMEN_HIGH - 0.6));
  add(platform, 'brick', extrude(WUMEN_PLATFORM, WUMEN_HIGH - 0.6, WUMEN_HIGH));
  add(platform, 'red', extrude(offsetRing(WUMEN_PLATFORM, -0.1), WUMEN_HIGH, WUMEN_HIGH + 1.0, [offsetRing(WUMEN_PLATFORM, -0.6)]));
  // Three gateways in the front, one in the inner face of each wing.
  const gates = new Soup();
  for (const dx of [-12, 0, 12]) gates.append(gatewayZ(WUMEN_X + dx, -546.2, -1, dx === 0 ? 6 : 5.2, dx === 0 ? 5.6 : 4.8));
  gates.append(gatewayX(40.7, -578, -1, 4.6, 4.2));
  gates.append(gatewayX(-38.8, -578, 1, 4.6, 4.2));
  for (const dx of [-12, 0, 12]) gates.append(gatewayZ(WUMEN_X + dx, -518.8, 1, dx === 0 ? 6 : 5.2, dx === 0 ? 5.6 : 4.8));
  add(platform, 'gate', gates);
  // Collision: the body and the two wings (convex pieces).
  shapes.push({ kind: 'prism', outline: rect(-63.2, 61.9, -546.3, -519), bottom: -1, top: WUMEN_HIGH + 1 });
  shapes.push({ kind: 'prism', outline: rect(-63.0, -38.8, -626.9, -546.3), bottom: -1, top: WUMEN_HIGH + 1 });
  shapes.push({ kind: 'prism', outline: rect(40.7, 62.3, -626.0, -546.3), bottom: -1, top: WUMEN_HIGH + 1 });
  const h = hallParts();
  const base = WUMEN_HIGH;
  const main: HallDraft = {
    x: WUMEN_X,
    z: -532.6,
    base,
    walls: { hw: 29.0, hd: 9.8, top: base + 9.6 },
    bays: 9,
    lower: { eave: { hw: 32.4, hd: 13.0, y: base + 8.4 }, storey: { hw: 26.6, hd: 7.6, top: base + 13.6 } },
    roof: { kind: 'hip', eave: { hw: 30.4, hd: 11.6, y: base + 12.8 }, ridgeHalf: 17 },
    ridges: true,
  };
  appendHall(h, hall(finishHall(main, WUMEN_TOP), shapes));
  // Bell and drum pavilions beside the hall.
  for (const dx of [-38.2, 38.6]) {
    appendHall(
      h,
      hall(
        {
          x: WUMEN_X + dx - 0.4,
          z: -532.6,
          base,
          walls: { hw: 4.6, hd: 4.6, top: base + 6.2 },
          bays: 3,
          roof: { kind: 'hipGable', eave: { hw: 6.4, hd: 6.4, y: base + 5.6 }, top: base + 10.6, gableAt: 0.45 },
        },
        shapes,
      ),
    );
  }
  // Wing galleries (13 bays, single eave) and the four square pavilions (double-eaved pyramidal roofs).
  for (const wx of [-51.0, 51.5]) {
    appendHall(
      h,
      hall(
        {
          x: wx,
          z: -578.4,
          alongZ: true,
          base,
          walls: { hw: 30.4, hd: 4.4, top: base + 6.4 },
          bays: 13,
          roof: { kind: 'hip', eave: { hw: 32.2, hd: 6.2, y: base + 5.8 }, top: base + 11.2 },
        },
        shapes,
      ),
    );
    for (const pz of [-531.0, -615.8]) {
      appendHall(
        h,
        hall(
          {
            x: wx,
            z: pz,
            base,
            walls: { hw: 6.8, hd: 6.8, top: base + 8.0 },
            bays: 3,
            lower: { eave: { hw: 9.4, hd: 9.4, y: base + 7.0 }, storey: { hw: 5.6, hd: 5.6, top: base + 11.6 } },
            roof: { kind: 'pyramid', eave: { hw: 8.4, hd: 8.4, y: base + 11.0 }, top: base + 19.6 },
          },
          shapes,
        ),
      );
    }
  }
  return { platform, hall: fromHall(h) };
}

interface WallGate {
  node: string;
  platform: XZ[];
  overall: number;
  spec: HallDraft;
  gateways: Soup;
}

/** The Gate of Divine Might (31 m) and the East and West Glorious Gates: double-eaved hip roofs on platforms in the wall. */
function wallGates(): WallGate[] {
  const high = 10;
  // The East and West Glorious Gates are lower than the Gate of Divine Might (OpenStreetMap: 27 m).
  const SIDE_GATE = 27;
  const shenwu = new Soup();
  for (const dx of [-11, 0, 11]) {
    shenwu.append(gatewayZ(-0.65 + dx, 393.5, -1, 5.2, 4.6));
    shenwu.append(gatewayZ(-0.65 + dx, 419.4, 1, 5.2, 4.6));
  }
  const dong = new Soup();
  const xi = new Soup();
  for (const dz of [-9, 0, 9]) {
    dong.append(gatewayX(-353.4, -410.45 + dz, 1, 4.6, 4.2));
    dong.append(gatewayX(-377.9, -410.45 + dz, -1, 4.6, 4.2));
    xi.append(gatewayX(345.6, -413.85 + dz, -1, 4.6, 4.2));
    xi.append(gatewayX(373.7, -413.85 + dz, 1, 4.6, 4.2));
  }
  const side = (x: number, z: number): HallDraft => ({
    x,
    z,
    alongZ: true,
    base: high,
    walls: { hw: 19.3, hd: 7.3, top: high + 7.0 },
    bays: 7,
    lower: { eave: { hw: 21.6, hd: 9.6, y: high + 6.0 }, storey: { hw: 17.2, hd: 5.4, top: high + 10.8 } },
    roof: { kind: 'hip', eave: { hw: 19.8, hd: 8.2, y: high + 10.2 }, ridgeHalf: 11 },
    ridges: true,
  });
  return [
    {
      node: 'shenwumen',
      platform: rect(-26.6, 25.3, 393.5, 419.4),
      overall: 31,
      spec: {
        x: -0.65,
        z: 406.4,
        base: high,
        walls: { hw: 18.6, hd: 7.6, top: high + 7.6 },
        bays: 7,
        lower: { eave: { hw: 21.0, hd: 10.3, y: high + 6.6 }, storey: { hw: 16.6, hd: 5.6, top: high + 11.6 } },
        roof: { kind: 'hip', eave: { hw: 19.4, hd: 8.6, y: high + 11.0 }, ridgeHalf: 11 },
        ridges: true,
      },
      gateways: shenwu,
    },
    { node: 'donghuamen', platform: rect(-377.9, -353.4, -436.8, -384.1), overall: SIDE_GATE, spec: side(-365.65, -410.45), gateways: dong },
    { node: 'xihuamen', platform: rect(345.6, 373.7, -438.6, -389.1), overall: SIDE_GATE, spec: side(359.65, -413.85), gateways: xi },
  ];
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('forbidden-city', PALETTE);
  const shapes: CollisionShape[] = [];
  const put = (name: string, pivot: V3, parts: Parts, crease = 40) => {
    model.add(model.node(name, pivot), parts as Record<string, Soup>, crease);
  };
  put('walls', [0, 0, 0], walls(shapes));
  put('corner-towers', [0, WALKWAY, 0], cornerTowers(shapes));
  put('moat', [0, 0, 0], moat());
  const w = wumen(shapes);
  put('wumen', [WUMEN_X, 0, -560], w.platform);
  put('wumen-hall', [WUMEN_X, WUMEN_HIGH, -560], w.hall);
  for (const g of wallGates()) {
    const p: Parts = {};
    add(p, 'wall', extrude(g.platform, -1, 9.4));
    add(p, 'brick', extrude(g.platform, 9.4, 10));
    add(p, 'gate', g.gateways);
    shapes.push({ kind: 'prism', outline: g.platform, bottom: -1, top: 10 });
    put(`${g.node}-platform`, [g.spec.x, 0, g.spec.z], p);
    put(g.node, [g.spec.x, g.spec.base, g.spec.z], fromHall(hall(finishHall(g.spec, g.overall), shapes)));
  }
  put('terrace', [0, 0, -110], terrace(shapes));
  put('platforms', [0, 0, 0], platforms(shapes));
  for (const b of AXIS_HALLS) {
    const spec = finishHall(b.draft, b.overall);
    put(b.node, [spec.x, spec.base, spec.z], fromHall(hall(spec, shapes)));
  }
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** Strips along the four walls, the corner towers, the gates and the axis (OpenStreetMap buildings replaced). */
function exclusion(): LandmarkExclusion[] {
  const zones: LandmarkExclusion[] = [];
  const outer = offsetRing(WALL_OUTLINE, 3);
  const inner = offsetRing(WALL_OUTLINE, -WALL_BASE - 3);
  for (let j = 0; j < 4; j++) {
    zones.push({ kind: 'polygon', points: [outer[j], outer[(j + 1) % 4], inner[(j + 1) % 4], inner[j]] });
  }
  for (let i = 0; i < 4; i++) {
    const { o, u, v } = corner(i);
    const at = (a: number, b: number): XZ => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b];
    zones.push({ kind: 'polygon', points: [at(-3, -3), at(31, -3), at(31, 31), at(-3, 31)] });
  }
  zones.push({ kind: 'polygon', points: offsetRing(WUMEN_PLATFORM, 2) });
  for (const g of wallGates()) zones.push({ kind: 'polygon', points: offsetRing(g.platform, 3) });
  zones.push({ kind: 'polygon', points: offsetRing(TIER_1, 3) });
  zones.push({ kind: 'polygon', points: rect(-35, 37, -390, -345) });
  zones.push({ kind: 'polygon', points: rect(-20, 23, 44, 129) });
  zones.push({ kind: 'polygon', points: offsetRing(INNER_TERRACE, 2) });
  return zones;
}

/** Inside the moat's outer edge, with a margin: the courtyards are level paving, the data has trees and roofs on them. */
const SITE: XZ[] = [
  [455, -632],
  [455, 500],
  [-456, 500],
  [-456, -632],
];

const terrain: LandmarkTerrainZone[] = [
  {
    shape: { kind: 'polygon', points: SITE },
    mode: 'flatten',
    // The moat surface and the open courtyards read 46-49 m above sea level in the data.
    heightMslM: 47,
    blendM: 30,
  },
];

const dimensions: PublishedDimension[] = [
  {
    // Each side wall is 963 m long in OpenStreetMap; the north and south walls are 0.6 degrees off square to the axis there,
    // which adds 8 m to the box around the circuit.
    what: 'length of the walled palace, north to south (961 m), as the extent of the slightly skewed wall circuit',
    valueM: 961,
    toleranceM: 11,
    measure: { kind: 'extent', axis: 'z', node: 'walls' },
    source: WIKI,
  },
  { what: 'width of the walled palace, east to west (753 m)', valueM: 753, toleranceM: 4, measure: { kind: 'extent', axis: 'x', node: 'walls' }, source: WIKI },
  { what: 'height of the wall to the top of its parapet (9.9 m)', valueM: PARAPET, toleranceM: 0.1, measure: { kind: 'max', axis: 'y', node: 'walls' }, source: ZH_GUGONG },
  { what: 'Meridian Gate, overall height (37.95 m)', valueM: WUMEN_TOP, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'wumen-hall' }, source: WUMEN },
  { what: 'Meridian Gate, height of its platform (12 m)', valueM: WUMEN_HIGH, toleranceM: 0.05, measure: { kind: 'min', axis: 'y', node: 'wumen-hall' }, source: WUMEN },
  { what: 'Hall of Supreme Harmony, overall height with the terrace (35.05 m)', valueM: 35.05, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'taihedian' }, source: ZH_TAIHE },
  { what: 'Hall of Supreme Harmony, height above the terrace (26.92 m)', valueM: 26.92, toleranceM: 0.3, measure: { kind: 'extent', axis: 'y', node: 'taihedian' }, source: ZH_TAIHE },
  { what: 'Hall of Central Harmony, height (29 m)', valueM: 29, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'zhonghedian' }, source: ZH_ZHONGHE },
  { what: 'Hall of Preserving Harmony, height (29.5 m)', valueM: 29.5, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'baohedian' }, source: ZH_BAOHE },
  { what: 'Gate of Supreme Harmony, overall height (23.8 m)', valueM: 23.8, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'taihemen' }, source: ZH_TAIHEMEN },
  { what: 'Gate of Divine Might, overall height (31 m)', valueM: 31, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'shenwumen' }, source: ZH_SHENWU },
  { what: 'corner towers, overall height (27.5 m)', valueM: 27.5, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'corner-towers' }, source: CORNER },
];

const definition: LandmarkDefinition = {
  id: 'forbidden-city',
  anchor: { latDeg: 39.91727, lonDeg: 116.3907456 },
  anchorNote:
    'On the central axis level with the list coordinate (the OpenStreetMap "Forbidden City" point), 2.1 m west of it; the axis is the ' +
    'line through the centres of the Meridian Gate, the three great halls and the Gate of Divine Might in OpenStreetMap.',
  headingDeg: 357.9,
  headingNote:
    'The central axis runs 2.1 degrees west of true north (OpenStreetMap: the halls on it and the east and west walls); +Z points north along it.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: exclusion(),
  terrain,
  placement: {
    samples: [
      [200, -300],
      [-200, -300],
      [200, 250],
      [-200, 250],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Forbidden City (Wikipedia): 961 x 753 m, 7.9 m wall 8.62 m thick at the base and 6.66 m at the top, 52 m moat, yellow roofs', url: WIKI },
    { label: '北京故宫 (Chinese Wikipedia): wall 9.9 m high', url: ZH_GUGONG },
    { label: '太和殿 (Chinese Wikipedia): 63.96 x 37 m, 26.92 m high, 35.05 m with the 8.13 m terrace, double-eaved hip roof', url: ZH_TAIHE },
    { label: '中和殿 (Chinese Wikipedia): 29 m, single-eaved pyramidal roof', url: ZH_ZHONGHE },
    { label: '保和殿 (Chinese Wikipedia): 29.5 m, double-eaved hip-and-gable roof', url: ZH_BAOHE },
    { label: '太和门 (Chinese Wikipedia): 23.8 m, double-eaved hip-and-gable roof', url: ZH_TAIHEMEN },
    { label: '神武门 (Chinese Wikipedia): 31 m, double-eaved hip roof', url: ZH_SHENWU },
    { label: 'Meridian Gate (Travel China Guide): 37.95 m on a 12 m platform; 午门 (Chinese Wikipedia): hall 60.05 x 25 m, wings of 13 bays', url: WUMEN },
    { label: 'Corner towers (Visit Beijing): 27.5 m, three tiers of eaves, 72 ridges', url: CORNER },
    { label: 'OpenStreetMap (API map data): wall, moat, gates, terrace tiers and halls, outlines and positions', url: OSM },
  ],
  dimensions,
};

export default definition;
