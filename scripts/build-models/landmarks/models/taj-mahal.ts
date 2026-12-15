/**
 * The Taj Mahal, Agra (1632-1653): the white marble mausoleum on its square plinth with the
 * four minarets, the red sandstone riverfront terrace (chameli farsh) with the mosque to the
 * west, its twin the jawab (guest house) to the east and the octagonal towers on the Yamuna,
 * the charbagh with its cross of water channels, the raised marble tank, the lines of
 * cypresses and the sixteen parterres, the enclosure walls with their corner towers and the
 * pavilions at the ends of the cross axis, and the Great Gate (darwaza-i rauza) with its two
 * rows of eleven chhatris.
 *
 * Model frame: +Z north (the axis of the complex: the garden lies to the south, the river to
 * the north), +X WEST, origin at the centre of the mausoleum's plinth at garden level (y = 0,
 * 162 m above sea level after the terrain zone below). Dimensions: Koch and Barraud's survey as
 * tabulated on Wikipedia, and the main Wikipedia article; positions and orientation from the
 * OpenStreetMap parts of the mausoleum.
 */
import { Model } from '../../lib/model';
import { box, ellipsoid, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { Frame, offsetRing, prism, type XZ } from '../architecture';
import { archedSlab, archPanel, chhatri, finial, octagon, onionDome, rectPanel, type ArchSpec } from '../mughal';
import { boxShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  marble: { color: '#eeeae1', metallic: 0, roughness: 0.5 },
  /** Marble in the depth of the niches (the shade the recess casts). */
  marbleShade: { color: '#bdb6a8', metallic: 0, roughness: 0.6 },
  /** Black marble inlay: calligraphy bands, doorways, lattice screens. */
  inlay: { color: '#4d4843', metallic: 0, roughness: 0.6 },
  calligraphy: { color: '#9a948a', metallic: 0, roughness: 0.6 },
  gold: { color: '#c2a050', metallic: 0.8, roughness: 0.35 },
  sandstone: { color: '#a5523a', metallic: 0, roughness: 0.85 },
  sandstoneDark: { color: '#6e3426', metallic: 0, roughness: 0.9 },
  paving: { color: '#b39a86', metallic: 0, roughness: 0.92 },
  grass: { color: '#5b7a37', metallic: 0, roughness: 0.95 },
  tree: { color: '#3b5a2c', metallic: 0, roughness: 0.95 },
  cypress: { color: '#2c4626', metallic: 0, roughness: 0.95 },
  water: { color: '#47707f', metallic: 0.1, roughness: 0.15 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Taj_Mahal';
const KOCH = 'https://en.wikipedia.org/wiki/Origins_and_architecture_of_the_Taj_Mahal';
const OSM = 'https://www.openstreetmap.org/#map=18/27.1750/78.0421';

/** Levels above the garden (y = 0). */
const TERRACE_TOP = 1.2;
const PLINTH_TOP = TERRACE_TOP + 6;
const PARAPET = 31.7;
const PISHTAQ_TOP = PLINTH_TOP + 33;
const DRUM_TOP = 38;
const BULB_H = 23.5;
const TOP = 73;
/** Plan of the mausoleum: half-width at the pishtaqs, at the side bays, the corner chamfer, the depth of the niches. */
const H_P = 56.9 / 2;
const H_S = 27.6;
const CHAMFER = 7.6;
const NICHE = 3.6;
const DRUM_R = 11.6;
const PLINTH_HALF = 95.5 / 2;
const MINARET_AT = 47.5;
const MINARET_H = 43.02;
/** Riverfront terrace (300 x 111.89 m), the charbagh (296.31 m square) south of it, the Great Gate. */
const TERRACE_HALF_X = 150;
const TERRACE_HALF_Z = 111.89 / 2;
const GARDEN_HALF = 296.31 / 2;
const GARDEN_N = -TERRACE_HALF_Z;
const GARDEN_S = GARDEN_N - 2 * GARDEN_HALF;
const GARDEN_ZC = (GARDEN_N + GARDEN_S) / 2;
const GATE_Z = GARDEN_S - 13.7;
const GATE_HALF_X = 41.2 / 2;
const GATE_HALF_Z = 34 / 2;
const GATE_TOP = 23.07;
/** Mosque (west) and jawab (east): 56.6 x 23.38 m, centred 138.3 m from the axis. */
const MOSQUE_X = 138.3;
const MOSQUE_HALF_L = 56.6 / 2;
const MOSQUE_HALF_D = 23.38 / 2;
const WALL_H = 7;
const WALL_T = 1.8;

function put(parts: Parts, mat: Mat, soup: Soup): void {
  const s = parts[mat];
  if (s) s.append(soup);
  else parts[mat] = soup;
}

/** Octagon of the mausoleum: half-width h, chamfer c (x west, z north). */
function tombOutline(h: number, c: number): XZ[] {
  return [
    [h, h - c],
    [h - c, h],
    [-(h - c), h],
    [-h, h - c],
    [-h, -(h - c)],
    [-(h - c), -h],
    [h - c, -h],
    [h, -(h - c)],
  ];
}

/** The four faces and four chamfers of the mausoleum, each in its own frame (local +z outward). */
const FACES = [0, 90, 180, 270].map((b) => new Frame(0, 0, b));
const CHAMFERS = [45, 135, 225, 315].map((b) => new Frame(0, 0, b));
/** Distance of a chamfer face from the centre, and its length. */
const CHAMFER_D = (2 * H_S - CHAMFER) / Math.SQRT2;
const CHAMFER_L = CHAMFER * Math.SQRT2;

function bayArches(m: number, a: number): ArchSpec[] {
  return [
    { m, a, sill: PLINTH_TOP + 1.2, spring: PLINTH_TOP + 8.6, rise: a * 1.2 },
    { m, a, sill: PLINTH_TOP + 12.6, spring: PLINTH_TOP + 19.2, rise: a * 1.2 },
  ];
}

function mausoleum(shapes: CollisionShape[]): { tomb: Parts; dome: Parts } {
  const tomb: Parts = {};
  const dome: Parts = {};
  const side = tombOutline(H_S, CHAMFER);
  const core = offsetRing(side, -NICHE);
  const coreD = H_S - NICHE;
  // The core: what shows at the back of the niches.
  put(tomb, 'marbleShade', extrude(core, PLINTH_TOP - 0.5, PARAPET));
  for (const f of FACES) {
    // The pishtaq: the great arched portal, standing proud of the side bays.
    const portal: ArchSpec = { m: 0, a: 6.6, sill: PLINTH_TOP, spring: PLINTH_TOP + 16.8, rise: 9.6 };
    put(tomb, 'marble', f.place(archedSlab(-10.5, 10.5, PLINTH_TOP, PISHTAQ_TOP, coreD - 0.2, H_P, [portal], 8)));
    // Calligraphy band framing the arch, the doorway and the lattice window at the back of the niche.
    const z = H_P + 0.03;
    put(tomb, 'calligraphy', f.place(rectPanel(-8.4, -7.5, PLINTH_TOP, PLINTH_TOP + 28.3, z)));
    put(tomb, 'calligraphy', f.place(rectPanel(7.5, 8.4, PLINTH_TOP, PLINTH_TOP + 28.3, z)));
    put(tomb, 'calligraphy', f.place(rectPanel(-8.4, 8.4, PLINTH_TOP + 28.3, PLINTH_TOP + 29.2, z)));
    put(tomb, 'inlay', f.place(archPanel({ m: 0, a: 2.4, sill: PLINTH_TOP, spring: PLINTH_TOP + 5.3, rise: 2.9 }, coreD + 0.03)));
    put(tomb, 'inlay', f.place(archPanel({ m: 0, a: 3.6, sill: PLINTH_TOP + 9.5, spring: PLINTH_TOP + 15.2, rise: 4.2 }, coreD + 0.03)));
    // Side bays: two storeys of arched niches.
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? 10.5 : -(H_S - CHAMFER);
      const x1 = s > 0 ? H_S - CHAMFER : -10.5;
      const m = (x0 + x1) / 2;
      put(tomb, 'marble', f.place(archedSlab(x0, x1, PLINTH_TOP, PARAPET, coreD - 0.2, H_S, bayArches(m, 3.0))));
      for (const o of bayArches(m, 1.6)) put(tomb, 'inlay', f.place(archPanel({ ...o, spring: o.spring - 1.2 }, coreD + 0.03)));
    }
    // Guldastas: the slender pinnacles on the edges of the pishtaq.
    for (const s of [-1, 1]) {
      const [px, , pz] = f.p(s * 10.5, 0, H_P - 0.9);
      put(tomb, 'marble', prism(px, pz, 0.6, PLINTH_TOP, PISHTAQ_TOP + 2.6, 8));
      put(tomb, 'marble', onionDome(px, PISHTAQ_TOP + 2.6, pz, 0.7, 1.8, 8));
    }
    shapes.push(f.box([-10.5, PLINTH_TOP, coreD - 0.2], [10.5, PISHTAQ_TOP, H_P]));
  }
  for (const f of CHAMFERS) {
    const h = CHAMFER_L / 2;
    put(tomb, 'marble', f.place(archedSlab(-h, h, PLINTH_TOP, PARAPET, CHAMFER_D - NICHE - 0.2, CHAMFER_D, bayArches(0, 2.9))));
    for (const o of bayArches(0, 1.5)) put(tomb, 'inlay', f.place(archPanel({ ...o, spring: o.spring - 1.2 }, CHAMFER_D - NICHE + 0.03)));
  }
  // Pinnacles on the eight corners of the octagon.
  for (const [cx, cz] of side) {
    put(tomb, 'marble', prism(cx, cz, 0.55, PLINTH_TOP, PARAPET + 3.6, 8));
    put(tomb, 'marble', onionDome(cx, PARAPET + 3.6, cz, 0.62, 1.5, 8));
  }
  // Parapet cornice and roof.
  put(tomb, 'marble', extrude(offsetRing(side, 0.35), PARAPET - 0.7, PARAPET + 0.5));
  shapes.push({ kind: 'prism', outline: side, bottom: PLINTH_TOP - 0.5, top: PARAPET + 0.5 });

  // Drum, dome, finial.
  put(dome, 'marble', tube([0, PARAPET, 0], [0, DRUM_TOP, 0], DRUM_R, DRUM_R, { segments: 32, capStart: false, capEnd: true }));
  put(dome, 'marble', tube([0, PARAPET + 0.4, 0], [0, PARAPET + 1.4, 0], DRUM_R + 0.5, DRUM_R + 0.5, { segments: 32 }));
  put(dome, 'marble', tube([0, DRUM_TOP - 0.8, 0], [0, DRUM_TOP, 0], DRUM_R + 0.45, DRUM_R + 0.45, { segments: 32 }));
  const bulb = 1.233;
  put(dome, 'marble', onionDome(0, DRUM_TOP, 0, DRUM_R, BULB_H, 40, bulb));
  put(dome, 'gold', finial(0, DRUM_TOP + BULB_H - 1.6, 0, TOP, 1.15, 10));
  shapes.push({ kind: 'cylinder', base: [0, PARAPET, 0], radius: DRUM_R, height: DRUM_TOP - PARAPET });
  const r = (t: number) => DRUM_R * t;
  const bands: [number, number, number, number][] = [
    [0, 0.24, r(1), r(bulb)],
    [0.24, 0.48, r(bulb), r(bulb - 0.12)],
    [0.48, 0.71, r(bulb - 0.12), r(bulb - 0.58)],
    [0.71, 0.89, r(bulb - 0.58), r(0.22)],
  ];
  for (const [t0, t1, r0, r1] of bands) {
    shapes.push({ kind: 'frustum', base: [0, DRUM_TOP + t0 * BULB_H, 0], height: (t1 - t0) * BULB_H, radiusBottom: r0, radiusTop: r1 });
  }
  const tipY = DRUM_TOP + 0.89 * BULB_H;
  shapes.push({ kind: 'cylinder', base: [0, tipY, 0], radius: 1.2, height: TOP - tipY });
  // The four chhatris on the roof around the drum.
  for (const [sx, sz] of [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    const c = chhatri(sx * 14.6, sz * 14.6, PARAPET + 0.5, 47, 3.8);
    put(dome, 'marble', c.body.append(c.dome));
    put(dome, 'gold', c.finial);
    shapes.push({ kind: 'cylinder', base: [sx * 14.6, PARAPET, sz * 14.6], radius: 4.2, height: 47 - PARAPET });
  }
  return { tomb, dome };
}

function plinth(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  put(p, 'marble', box([-PLINTH_HALF, -2, -PLINTH_HALF], [PLINTH_HALF, PLINTH_TOP, PLINTH_HALF]));
  // Blind arcade along the four faces.
  for (const f of FACES) {
    const n = 15;
    const pitch = (2 * PLINTH_HALF - 12) / n;
    for (let i = 0; i < n; i++) {
      const m = -PLINTH_HALF + 6 + pitch * (i + 0.5);
      put(p, 'marbleShade', f.place(archPanel({ m, a: pitch * 0.34, sill: TERRACE_TOP + 0.8, spring: PLINTH_TOP - 2.6, rise: pitch * 0.4 }, PLINTH_HALF + 0.04)));
    }
  }
  shapes.push(boxShape([-PLINTH_HALF, -2, -PLINTH_HALF], [PLINTH_HALF, PLINTH_TOP, PLINTH_HALF]));
  return p;
}

/** A balcony ring of a minaret at height y: brackets below, a slab and a parapet. */
function balcony(x: number, z: number, y: number, r: number): Soup {
  const s = new Soup();
  s.append(tube([x, y - 1.1, z], [x, y, z], r, r + 0.9, { segments: 16, capStart: true, capEnd: false }));
  s.append(tube([x, y, z], [x, y + 0.9, z], r + 0.9, r + 0.85, { segments: 16, capStart: false, capEnd: true }));
  return s;
}

function minarets(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  for (const [sx, sz] of [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    const x = sx * MINARET_AT;
    const z = sz * MINARET_AT;
    put(p, 'marble', prism(x, z, 4.5, PLINTH_TOP, PLINTH_TOP + 1.6, 8));
    const shaftTop = PLINTH_TOP + 32.2;
    put(p, 'marble', tube([x, PLINTH_TOP + 1.6, z], [x, shaftTop, z], 3.25, 2.7, { segments: 16, capStart: false, capEnd: true }));
    for (const y of [PLINTH_TOP + 11.2, PLINTH_TOP + 21.7, shaftTop]) put(p, 'marble', balcony(x, z, y, 3.25 - (0.55 * (y - PLINTH_TOP)) / 32.2));
    for (const y of [PLINTH_TOP + 6.2, PLINTH_TOP + 16.4, PLINTH_TOP + 26.9]) {
      const rr = 3.25 - (0.55 * (y - PLINTH_TOP)) / 32.2 + 0.04;
      put(p, 'inlay', tube([x, y, z], [x, y + 0.35, z], rr, rr, { segments: 16, capStart: false, capEnd: false }));
    }
    const c = chhatri(x, z, shaftTop + 0.9, PLINTH_TOP + MINARET_H, 2.9);
    put(p, 'marble', c.body.append(c.dome));
    put(p, 'gold', c.finial);
    shapes.push({ kind: 'frustum', base: [x, PLINTH_TOP, z], height: MINARET_H, radiusBottom: 3.6, radiusTop: 2.9 });
  }
  return p;
}

/**
 * The mosque (west) or the jawab (east): a red sandstone hall on a platform, its pishtaq and
 * side arches facing the mausoleum, octagonal corner towers, three white marble domes.
 */
function redHall(f: Frame, shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const L = MOSQUE_HALF_L;
  const D = MOSQUE_HALF_D;
  const base = TERRACE_TOP + 1.2;
  const wall = 15.5;
  const portalTop = TERRACE_TOP + 20.3;
  put(p, 'sandstone', f.place(box([-L - 1.2, -1, -D - 0.5], [L + 1.2, base, D + 1.8])));
  put(p, 'sandstone', f.place(box([-L, base - 0.5, -D], [L, wall, D - 3.4])));
  put(p, 'sandstone', f.place(box([-L - 0.3, wall - 0.6, -D - 0.3], [L + 0.3, wall + 0.4, D + 0.3])));
  // Pishtaq and the four side arches.
  const portal: ArchSpec = { m: 0, a: 4.6, sill: base, spring: base + 10, rise: 5.8 };
  put(p, 'sandstone', f.place(archedSlab(-8, 8, base, portalTop, D - 3.6, D + 0.6, [portal], 8)));
  for (const s of [-1, 1]) {
    const arches: ArchSpec[] = [12, 20].map((m) => ({ m: s * m, a: 2.6, sill: base, spring: base + 6, rise: 3.2 }));
    put(p, 'sandstone', f.place(archedSlab(s > 0 ? 8 : -L, s > 0 ? L : -8, base, wall, D - 3.6, D, arches)));
  }
  put(p, 'sandstoneDark', f.place(archPanel({ m: 0, a: 2.2, sill: base, spring: base + 4.5, rise: 2.5 }, D - 3.37)));
  // White marble outlines of the portal.
  for (const [x0, x1, y0, y1] of [
    [-5.6, -5.0, base, base + 15.6],
    [5.0, 5.6, base, base + 15.6],
    [-5.6, 5.6, base + 15.6, base + 16.2],
    [-8, -7.4, base, portalTop],
    [7.4, 8, base, portalTop],
    [-8, 8, portalTop - 0.6, portalTop],
  ]) {
    put(p, 'marble', f.place(rectPanel(x0, x1, y0, y1, D + 0.63)));
  }
  for (const s of [-1, 1]) {
    const [gx, , gz] = f.p(s * 8, 0, D + 0.2);
    put(p, 'sandstone', prism(gx, gz, 0.5, base, portalTop + 2.2, 8));
    put(p, 'marble', onionDome(gx, portalTop + 2.2, gz, 0.6, 1.4, 8));
  }
  // Octagonal corner towers with chhatris.
  for (const [lx, lz] of [
    [-L + 2.2, -D + 2.2],
    [L - 2.2, -D + 2.2],
    [-L + 2.2, D - 2.2],
    [L - 2.2, D - 2.2],
  ]) {
    const [tx, , tz] = f.p(lx, 0, lz);
    put(p, 'sandstone', prism(tx, tz, 2.4, base, 19.8, 8));
    const c = chhatri(tx, tz, 19.8, 25.5, 2.2);
    put(p, 'sandstone', c.body);
    put(p, 'marble', c.dome);
    put(p, 'gold', c.finial);
    shapes.push({ kind: 'cylinder', base: [tx, base, tz], radius: 2.7, height: 25.5 - base });
  }
  // Three domes on drums.
  for (const [lx, r, h, top] of [
    [0, 5.6, 9.8, 31.3],
    [-15.5, 4.0, 7.0, 26.6],
    [15.5, 4.0, 7.0, 26.6],
  ]) {
    const [dx, , dz] = f.p(lx, 0, -1.6);
    const drumTop = wall + (r > 5 ? 2.6 : 1.7);
    put(p, 'sandstone', tube([dx, wall, dz], [dx, drumTop, dz], r, r, { segments: 24, capStart: false, capEnd: true }));
    put(p, 'marble', onionDome(dx, drumTop, dz, r, h, 16, 1.15));
    put(p, 'gold', finial(dx, drumTop + h - 0.6, dz, top, r * 0.12, 6));
    shapes.push({ kind: 'cylinder', base: [dx, wall, dz], radius: r * 1.15, height: top - wall });
  }
  shapes.push(f.box([-L - 1.2, -1, -D - 0.5], [L + 1.2, wall + 0.4, D + 1.8]));
  shapes.push(f.box([-8, base, D - 3.6], [8, portalTop, D + 0.6]));
  return p;
}

function terrace(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  put(p, 'sandstone', box([-TERRACE_HALF_X, -10, -TERRACE_HALF_Z], [TERRACE_HALF_X, TERRACE_TOP, TERRACE_HALF_Z]));
  // Blind arcade on the river front.
  const north = new Frame(0, 0, 0);
  const n = 26;
  const pitch = (2 * TERRACE_HALF_X - 30) / n;
  for (let i = 0; i < n; i++) {
    const m = -TERRACE_HALF_X + 15 + pitch * (i + 0.5);
    put(p, 'sandstoneDark', north.place(archPanel({ m, a: pitch * 0.32, sill: -7.5, spring: -3.2, rise: pitch * 0.36 }, TERRACE_HALF_Z + 0.04)));
  }
  // The two small tanks in front of the mosque and the jawab.
  for (const s of [-1, 1]) put(p, 'water', box([s * 78 - 4.5, TERRACE_TOP - 0.2, -5], [s * 78 + 4.5, TERRACE_TOP + 0.06, 5]));
  shapes.push(boxShape([-TERRACE_HALF_X, -10, -TERRACE_HALF_Z], [TERRACE_HALF_X, TERRACE_TOP, TERRACE_HALF_Z]));
  return p;
}

/** An octagonal corner tower in red sandstone with a chhatri, from y0 to its finial at `top`. */
function cornerTower(p: Parts, shapes: CollisionShape[], x: number, z: number, r: number, y0: number, body: number, top: number): void {
  put(p, 'sandstone', prism(x, z, r, y0, body, 8));
  put(p, 'sandstone', extrude(octagon(x, z, r * 1.02), body - 1.2, body, [], 1.12 / 1.02, [x, z]));
  for (const t of [0.35, 0.68]) {
    const y = y0 + (body - y0) * t;
    put(p, 'marble', prism(x, z, r * 1.015, y, y + 0.4, 8));
  }
  const c = chhatri(x, z, body, top, r * 0.78);
  put(p, 'sandstone', c.body);
  put(p, 'marble', c.dome);
  put(p, 'gold', c.finial);
  shapes.push({ kind: 'cylinder', base: [x, y0, z], radius: r * 1.1, height: top - y0 });
}

function garden(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const W = GARDEN_HALF;
  const zc = GARDEN_ZC;
  put(p, 'paving', box([-W, -1, GARDEN_S], [W, 0.2, GARDEN_N]));
  // Sixteen parterres: each quadrant split in four by its own cross of walkways.
  const axisHalf = 12;
  const border = 4;
  const walk = 9;
  const bed = (2 * W / 2 - axisHalf - border - walk) / 2;
  const trees = new Soup();
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const i of [0, 1]) {
        for (const k of [0, 1]) {
          const x0 = sx * (axisHalf + i * (bed + walk));
          const z0 = zc + sz * (axisHalf + k * (bed + walk));
          const x1 = x0 + sx * bed;
          const z1 = z0 + sz * bed;
          const lo: [number, number] = [Math.min(x0, x1), Math.min(z0, z1)];
          const hi: [number, number] = [Math.max(x0, x1), Math.max(z0, z1)];
          put(p, 'grass', box([lo[0], 0.1, lo[1]], [hi[0], 0.32, hi[1]]));
          for (const [u, v, rr, hh] of [
            [0.18, 0.18, 4.6, 6.5],
            [0.82, 0.2, 4.2, 6],
            [0.2, 0.8, 4.4, 6.8],
            [0.8, 0.82, 4.8, 7.2],
            [0.5, 0.5, 5.2, 7.5],
          ]) {
            const tx = lo[0] + (hi[0] - lo[0]) * u;
            const tz = lo[1] + (hi[1] - lo[1]) * v;
            trees.append(ellipsoid([tx, hh, tz], [rr, hh * 0.72, rr], 6, 3));
          }
        }
      }
    }
  }
  put(p, 'tree', trees);
  // The cross of water channels and the raised marble tank.
  const tank = 17.5;
  for (const [x0, x1, z0, z1] of [
    [-3, 3, zc + tank, GARDEN_N],
    [-3, 3, GARDEN_S, zc - tank],
    [tank, W, zc - 3, zc + 3],
    [-W, -tank, zc - 3, zc + 3],
  ]) {
    put(p, 'water', box([x0, 0.05, z0], [x1, 0.27, z1]));
    put(p, 'marble', box([x0 - (x1 - x0 < 10 ? 0.8 : 0), 0.1, z0 - (z1 - z0 < 10 ? 0.8 : 0)], [x1 + (x1 - x0 < 10 ? 0.8 : 0), 0.24, z1 + (z1 - z0 < 10 ? 0.8 : 0)]));
  }
  put(p, 'marble', box([-tank, 0, zc - tank], [tank, 1.4, zc + tank]));
  put(p, 'water', box([-tank + 2.6, 1.3, zc - tank + 2.6], [tank - 2.6, 1.46, zc + tank - 2.6]));
  shapes.push(boxShape([-tank, -1, zc - tank], [tank, 1.4, zc + tank]));
  // The lines of cypresses along the long channel.
  const cypress = new Soup();
  for (const s of [-1, 1]) {
    for (const [from, to] of [
      [GARDEN_N - 7, zc + tank + 5],
      [zc - tank - 5, GARDEN_S + 7],
    ]) {
      const n = Math.round(Math.abs(to - from) / 6.6);
      for (let i = 0; i <= n; i++) {
        const z = from + ((to - from) * i) / n;
        cypress.append(tube([s * 7.6, 0.2, z], [s * 7.6, 9.5, z], 1.45, 0.05, { segments: 6, capStart: true, capEnd: false }));
      }
    }
  }
  put(p, 'cypress', cypress);
  return p;
}

function walls(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const W = GARDEN_HALF;
  const segments: [number, number, number, number, number][] = [
    // x0, x1, z0, z1, bearing of the garden-side face
    [W, W + WALL_T, GARDEN_S - WALL_T, GARDEN_N, 90],
    [-W - WALL_T, -W, GARDEN_S - WALL_T, GARDEN_N, 270],
    [GATE_HALF_X - 1, W + WALL_T, GARDEN_S - WALL_T, GARDEN_S, 0],
    [-W - WALL_T, -GATE_HALF_X + 1, GARDEN_S - WALL_T, GARDEN_S, 0],
  ];
  for (const [x0, x1, z0, z1, bearing] of segments) {
    put(p, 'sandstone', box([x0, -1, z0], [x1, WALL_H, z1]));
    put(p, 'sandstone', box([x0 - 0.25, WALL_H, z0 - 0.25], [x1 + 0.25, WALL_H + 0.5, z1 + 0.25]));
    shapes.push(boxShape([x0, -1, z0], [x1, WALL_H + 0.5, z1]));
    // Blind arcade on the garden side.
    const f = new Frame(0, 0, bearing);
    const along = bearing === 0 ? [x0, x1] : [z0, z1];
    const plane = bearing === 0 ? z1 : bearing === 90 ? -x0 : x1;
    const lo = Math.min(along[0], along[1]);
    const hi = Math.max(along[0], along[1]);
    const n = Math.round((hi - lo) / 7.5);
    const pitch = (hi - lo) / n;
    for (let i = 0; i < n; i++) {
      // Local x runs along the wall: for bearing 90 local +x is model +z, for 270 model -z.
      const c = lo + pitch * (i + 0.5);
      const m = bearing === 270 ? -c : c;
      put(p, 'sandstoneDark', f.place(archPanel({ m, a: pitch * 0.32, sill: 0.6, spring: 4.2, rise: pitch * 0.34 }, plane + 0.04)));
    }
  }
  // Corner towers: on the river front at the ends of the terrace, and at the south corners of the garden.
  for (const s of [-1, 1]) {
    cornerTower(p, shapes, s * (TERRACE_HALF_X - 6), TERRACE_HALF_Z - 6, 6.5, -10, 17, 25);
    cornerTower(p, shapes, s * (W - 3), GARDEN_S + 1, 5, -1, 14, 21);
  }
  // Pavilions at the ends of the cross axis (the west one houses the Taj Museum).
  for (const s of [-1, 1]) {
    const f = new Frame(s * (W - 6.5), GARDEN_ZC, s > 0 ? 90 : 270);
    const arches: ArchSpec[] = [
      { m: 0, a: 3.2, sill: 0.2, spring: 5.2, rise: 3.4 },
      { m: -9.5, a: 2.4, sill: 0.2, spring: 3.8, rise: 2.6 },
      { m: 9.5, a: 2.4, sill: 0.2, spring: 3.8, rise: 2.6 },
    ];
    put(p, 'sandstone', f.place(box([-17, -1, -6.5], [17, 10.5, 3.5])));
    put(p, 'sandstone', f.place(archedSlab(-17, 17, 0.2, 11.5, 3.3, 6.5, arches)));
    put(p, 'sandstone', f.place(box([-17.4, 11.5, -6.9], [17.4, 12.1, 6.9])));
    for (const lx of [-14.5, 14.5]) {
      const [cx, , cz] = f.p(lx, 0, 3.5);
      const c = chhatri(cx, cz, 12.1, 17.5, 2.2);
      put(p, 'sandstone', c.body);
      put(p, 'marble', c.dome);
      put(p, 'gold', c.finial);
      shapes.push({ kind: 'cylinder', base: [cx, 12.1, cz], radius: 2.6, height: 17.5 - 12.1 });
    }
    shapes.push(f.box([-17.4, -1, -6.9], [17.4, 12.1, 6.9]));
  }
  return p;
}

/** How far the gate's corner towers (circumradius 3.45 m, cornice 1.12 times wider) reach from their centres along x. */
const TOWER_REACH = 3.45 * 1.12 * Math.cos(Math.PI / 8);

/** The Great Gate: red sandstone, white outlines, the eleven chhatris over each facade. */
function gate(shapes: CollisionShape[]): Parts {
  const p: Parts = {};
  const X = GATE_HALF_X;
  const Z = GATE_HALF_Z;
  const side = 21.6;
  const g = new Frame(0, GATE_Z, 0);
  put(p, 'sandstone', g.place(box([-(X - 2.4), -1, -(Z - 2.6)], [X - 2.4, side, Z - 2.6])));
  for (const bearing of [0, 180]) {
    const f = g.child(0, 0, bearing);
    const portal: ArchSpec = { m: 0, a: 4.8, sill: 0.2, spring: 11, rise: 6 };
    put(p, 'sandstone', f.place(archedSlab(-9.2, 9.2, 0.2, GATE_TOP, Z - 2.8, Z, [portal], 8)));
    put(p, 'sandstoneDark', f.place(archPanel({ m: 0, a: 2.6, sill: 0.2, spring: 6.5, rise: 3 }, Z - 2.57)));
    for (const s of [-1, 1]) {
      const m = s * 12.9;
      const arches: ArchSpec[] = [
        { m, a: 2.2, sill: 0.2, spring: 5.2, rise: 2.6 },
        { m, a: 2.2, sill: 9.8, spring: 14.6, rise: 2.6 },
      ];
      put(p, 'sandstone', f.place(archedSlab(s > 0 ? 9.2 : -(X - 3.6), s > 0 ? X - 3.6 : -9.2, 0.2, side, Z - 2.8, Z - 0.4, arches)));
    }
    // White marble outlines: the arch frame and the edges of the pishtaq.
    for (const [x0, x1, y0, y1] of [
      [-6.3, -5.6, 0.2, 18.2],
      [5.6, 6.3, 0.2, 18.2],
      [-6.3, 6.3, 18.2, 18.9],
      [-9.2, -8.5, 0.2, GATE_TOP],
      [8.5, 9.2, 0.2, GATE_TOP],
      [-9.2, 9.2, GATE_TOP - 0.7, GATE_TOP],
    ]) {
      put(p, 'marble', f.place(rectPanel(x0, x1, y0, y1, Z + 0.03)));
    }
    // The row of eleven chhatris over the pishtaq.
    for (let i = 0; i < 11; i++) {
      const [cx, , cz] = f.p(-8.4 + 1.68 * i, 0, Z - 1.1);
      put(p, 'sandstone', prism(cx, cz, 0.78, GATE_TOP, GATE_TOP + 1.3, 8));
      put(p, 'marble', onionDome(cx, GATE_TOP + 1.3, cz, 0.7, 1.7, 6, 1.15));
      put(p, 'gold', tube([cx, GATE_TOP + 2.9, cz], [cx, GATE_TOP + 3.7, cz], 0.12, 0, { segments: 4, capStart: false }));
    }
    shapes.push(f.box([-9.2, GATE_TOP, Z - 2], [9.2, GATE_TOP + 3.7, Z - 0.2]));
  }
  for (const [lx, lz] of [
    [-(X - TOWER_REACH), -(Z - 3.9)],
    [X - TOWER_REACH, -(Z - 3.9)],
    [-(X - TOWER_REACH), Z - 3.9],
    [X - TOWER_REACH, Z - 3.9],
  ]) {
    const [tx, , tz] = g.p(lx, 0, lz);
    cornerTower(p, shapes, tx, tz, 3.45, -1, 24.5, 31);
  }
  shapes.push(g.box([-(X - 2.4), -1, -Z], [X - 2.4, GATE_TOP, Z]));
  return p;
}

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('taj-mahal', PALETTE);
  const shapes: CollisionShape[] = [];
  const add = (name: string, pivot: [number, number, number], parts: Parts, crease = 35) => {
    model.add(model.node(name, pivot), parts as Record<string, Soup>, crease);
  };
  add('terrace', [0, 0, 0], terrace(shapes));
  add('plinth', [0, 0, 0], plinth(shapes));
  const m = mausoleum(shapes);
  add('tomb', [0, PLINTH_TOP, 0], m.tomb, 30);
  add('dome', [0, DRUM_TOP, 0], m.dome, 50);
  add('minarets', [0, PLINTH_TOP, 0], minarets(shapes), 50);
  add('mosque', [MOSQUE_X, 0, 0], redHall(new Frame(MOSQUE_X, 0, 90), shapes));
  add('jawab', [-MOSQUE_X, 0, 0], redHall(new Frame(-MOSQUE_X, 0, 270), shapes));
  add('garden', [0, 0, GARDEN_ZC], garden(shapes), 50);
  add('walls', [0, 0, GARDEN_ZC], walls(shapes));
  add('gate', [0, 0, GATE_Z], gate(shapes));
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** Garden level above sea level: the open ground of the charbagh in the game's terrain data (159.5-162.5 m on the walkways; the 30 m data elsewhere holds the trees and the buildings). */
const GARDEN_MSL = 162;

const COMPLEX: [number, number][] = [
  [TERRACE_HALF_X + 2, TERRACE_HALF_Z + 0.5],
  [-TERRACE_HALF_X - 2, TERRACE_HALF_Z + 0.5],
  [-TERRACE_HALF_X - 2, GATE_Z - GATE_HALF_Z - 3],
  [TERRACE_HALF_X + 2, GATE_Z - GATE_HALF_Z - 3],
];

const terrain: LandmarkTerrainZone[] = [
  {
    // The data holds the mausoleum and the garden's trees as mounds up to 23 m high (184.9 m
    // on the terrace east of the plinth): the whole walled complex is levelled at garden level.
    shape: { kind: 'polygon', points: COMPLEX },
    mode: 'flatten',
    heightMslM: GARDEN_MSL,
    blendM: 12,
  },
];

const dimensions: PublishedDimension[] = [
  { what: 'height to the top of the finial', valueM: 73, toleranceM: 1, measure: { kind: 'max', axis: 'y' }, source: WIKI },
  { what: 'plinth side', valueM: 95.5, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'plinth' }, source: WIKI },
  { what: 'mausoleum side', valueM: 56.9, toleranceM: 0.5, measure: { kind: 'extent', axis: 'z', node: 'tomb' }, source: KOCH },
  { what: 'minaret height above the plinth', valueM: MINARET_H, toleranceM: 0.5, measure: { kind: 'extent', axis: 'y', node: 'minarets' }, source: KOCH },
  { what: 'mosque length', valueM: 56.6, toleranceM: 3, measure: { kind: 'extent', axis: 'z', node: 'mosque' }, source: KOCH },
  { what: 'riverfront terrace length', valueM: 300, toleranceM: 1, measure: { kind: 'extent', axis: 'x', node: 'terrace' }, source: KOCH },
  { what: 'riverfront terrace depth', valueM: 111.89, toleranceM: 1, measure: { kind: 'extent', axis: 'z', node: 'terrace' }, source: KOCH },
  { what: 'charbagh side (north-south)', valueM: 296.31, toleranceM: 1, measure: { kind: 'extent', axis: 'z', node: 'garden' }, source: KOCH },
  { what: 'Great Gate width', valueM: 41.2, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'gate' }, source: KOCH },
];

const definition: LandmarkDefinition = {
  id: 'taj-mahal',
  anchor: { latDeg: 27.1750143, lonDeg: 78.042095 },
  anchorNote:
    'Centre of the mausoleum and its plinth from the OpenStreetMap building parts (plinth, main block, minaret ' +
    'parts), 0.5 m west and 9.5 m south of the list coordinate. The OpenStreetMap garden beds lie about 9 m east of ' +
    'this axis; the mausoleum parts and the terrace tanks agree with each other, so the garden is drawn symmetric about ' +
    'the mausoleum.',
  headingDeg: 0,
  headingNote:
    'The complex is laid out north-south: the edges of the OpenStreetMap plinth and main block run within 0.4 degrees ' +
    'of true north and east (the older garden beds within 0.6 degrees).',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'polygon', points: COMPLEX }],
  terrain,
  placement: {
    // Inside the levelled zone: the garden, the terrace and the forecourt of the gate.
    samples: [
      [60, -120],
      [-60, -120],
      [60, -290],
      [-60, -290],
      [100, 20],
      [-100, 20],
    ],
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Taj Mahal (Wikipedia): plinth 95.5 m square and 6 m high, 73 m to the finial, dome, drum and finial', url: WIKI },
    {
      label: 'Origins and architecture of the Taj Mahal (Wikipedia), dimensional table after Koch and Barraud: terrace 300 x 111.89 m, charbagh 296.31 m, mausoleum 56.9 m, minarets 43.02 m, mosque 56.6 x 23.38 m, Great Gate 41.2 x 34 x 23.07 m',
      url: KOCH,
    },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): mausoleum parts, minarets, garden beds, tanks', url: OSM },
  ],
  dimensions,
};

export default definition;
