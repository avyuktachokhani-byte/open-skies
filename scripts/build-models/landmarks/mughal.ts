/**
 * Building blocks for Mughal and Indo-Islamic landmarks (Taj Mahal, Gateway of India): pointed
 * (two-centred) arches as wall notches, holes and flat niche panels, onion domes with their
 * finials, and chhatris (domed kiosks on columns). Everything is built in a local frame (see
 * architecture.ts `Frame`): a wall runs along local x, its outer face looks along local +z, y
 * is up. Every solid faces outward.
 */
import { polygon, revolve, tube } from '../lib/primitives';
import { Soup } from '../lib/soup';
import type { V3 } from '../lib/vec';
import { prism, regularPolygon, slabXY, type XZ } from './architecture';

/**
 * Points of a two-centred pointed arch over the span [m - a, m + a] springing at height s and
 * rising `rise` above it (rise = a gives a semicircle), from the left springing point over the
 * apex to the right one; `n` segments per side.
 */
export function pointedArch(m: number, a: number, s: number, rise: number, n = 6): [number, number][] {
  const R = (a * a + rise * rise) / (2 * a);
  const apexAngle = Math.acos(Math.max(-1, Math.min(1, (a - R) / R)));
  const left: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    const t = Math.PI - ((Math.PI - apexAngle) * k) / n;
    left.push([m - a + R + R * Math.cos(t), s + R * Math.sin(t)]);
  }
  const right = left
    .slice(0, -1)
    .reverse()
    .map(([x, y]): [number, number] => [2 * m - x, y]);
  return [...left, ...right];
}

/** An arch opening: its span, springing height and rise (see pointedArch), and the sill height. */
export interface ArchSpec {
  /** Centre of the span along the wall. */
  m: number;
  /** Half-span. */
  a: number;
  /** Sill (bottom of the opening). */
  sill: number;
  /** Springing height. */
  spring: number;
  /** Apex height above the springing line. */
  rise: number;
}

/** Closed outline (x, y) of an arched opening (for slab holes and niche panels). */
export function archOutline(o: ArchSpec, n = 6): [number, number][] {
  return [[o.m - o.a, o.sill], [o.m + o.a, o.sill], ...pointedArch(o.m, o.a, o.spring, o.rise, n).reverse()];
}

/**
 * A wall slab in the local (x, y) plane, local z from z0 (back) to z1 (front), spanning x0..x1
 * and y0..yTop, pierced by arched openings. Openings whose sill is at y0 are cut as notches
 * from the bottom edge (a doorway), the others as holes.
 */
export function archedSlab(x0: number, x1: number, y0: number, yTop: number, z0: number, z1: number, arches: readonly ArchSpec[], n = 6): Soup {
  const notches = arches.filter((o) => o.sill <= y0 + 1e-6).sort((p, q) => p.m - q.m);
  const holes = arches.filter((o) => o.sill > y0 + 1e-6).map((o) => archOutline(o, n));
  const outline: [number, number][] = [[x0, y0]];
  for (const o of notches) {
    outline.push([o.m - o.a, y0]);
    outline.push(...pointedArch(o.m, o.a, o.spring, o.rise, n));
    outline.push([o.m + o.a, y0]);
  }
  outline.push([x1, y0], [x1, yTop], [x0, yTop]);
  return slabXY(outline, z0, z1, holes);
}

/** A flat arch-shaped panel at local depth z, facing +z (a niche back, a dark doorway, a blind arch). */
export function archPanel(o: ArchSpec, z: number, n = 6): Soup {
  return polygon(
    archOutline(o, n).map(([x, y]): V3 => [x, y, z]),
    [0, 0, 1],
  );
}

/** A flat rectangle at local depth z facing +z (a marble frame strip, an inlay band). */
export function rectPanel(x0: number, x1: number, y0: number, y1: number, z: number): Soup {
  return new Soup().quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
}

/**
 * Profile [height above the base, radius] of an onion dome on a drum of radius r0: it swells
 * to `bulge` x r0 at about a third of its height and closes to a point at height h.
 */
export function onionProfile(r0: number, h: number, bulge = 1.22): [number, number][] {
  const rows: [number, number][] = [
    [0, r0],
    [0.04, r0 * (1 + (bulge - 1) * 0.45)],
    [0.12, r0 * (1 + (bulge - 1) * 0.85)],
    [0.24, r0 * bulge],
    [0.36, r0 * (bulge - 0.02)],
    [0.48, r0 * (bulge - 0.12)],
    [0.6, r0 * (bulge - 0.32)],
    [0.71, r0 * (bulge - 0.58)],
    [0.81, r0 * 0.4],
    [0.89, r0 * 0.22],
    [0.95, r0 * 0.1],
    [1, 0],
  ];
  return rows.map(([t, r]) => [t * h, r]);
}

/** An onion dome standing at (x, y0, z): drum radius r0, height h (see onionProfile). */
export function onionDome(x: number, y0: number, z: number, r0: number, h: number, segments = 24, bulge = 1.22): Soup {
  return revolve(onionProfile(r0, h, bulge), [x, y0, z], [0, 1, 0], segments);
}

/**
 * A finial (kalash) from (x, y0, z) up to y1: a stack of bulbs on a slender rod, `r` its
 * largest radius; `simple` gives one bulb and a spike (for small kiosks).
 */
export function finial(x: number, y0: number, z: number, y1: number, r: number, segments = 8, simple = false): Soup {
  const h = y1 - y0;
  const profile: [number, number][] = simple
    ? [
        [0, r * 0.6],
        [0.2, r],
        [0.4, r * 0.3],
        [1, 0],
      ]
    : [
        [0, r * 0.55],
        [0.06, r],
        [0.14, r * 0.45],
        [0.2, r * 0.85],
        [0.3, r * 0.35],
        [0.4, r * 0.6],
        [0.48, r * 0.22],
        [0.78, r * 0.16],
        [0.84, r * 0.32],
        [0.9, r * 0.12],
        [1, 0],
      ];
  return revolve(
    profile.map(([t, rr]) => [t * h, rr]),
    [x, y0, z],
    [0, 1, 0],
    segments,
  );
}

export interface ChhatriParts {
  /** Platform, columns, eave and drum (stone or marble). */
  body: Soup;
  /** The dome. */
  dome: Soup;
  /** The finial. */
  finial: Soup;
}

/**
 * A chhatri: an octagonal kiosk of `columns` slender columns on a platform, a projecting eave
 * (chajja), a low drum and an onion dome with a finial, centred at (x, z), standing on y0 with
 * outer radius r, its finial reaching y1.
 */
export function chhatri(x: number, z: number, y0: number, y1: number, r: number, columns = 8, domeSegments = 8): ChhatriParts {
  const h = y1 - y0;
  const body = new Soup();
  const platformTop = y0 + 0.08 * h;
  body.append(prism(x, z, r * 1.05, y0, platformTop, 8, 22.5));
  const colTop = y0 + 0.42 * h;
  const ring = regularPolygon(x, z, r * 0.8, columns, 22.5);
  for (const [cx, cz] of ring) {
    body.append(tube([cx, platformTop, cz], [cx, colTop, cz], r * 0.1, r * 0.09, { segments: 4, capStart: false, capEnd: false }));
  }
  // The chajja: a thin eave sloping out and down.
  const eaveTop = colTop + 0.06 * h;
  body.append(tube([x, colTop, z], [x, eaveTop, z], r * 1.25, r * 0.95, { segments: 8, capStart: true, capEnd: false }));
  const drumTop = eaveTop + 0.1 * h;
  body.append(prism(x, z, r * 0.85, eaveTop - 0.01, drumTop, 8, 22.5));
  const domeH = 0.28 * h;
  const dome = onionDome(x, drumTop, z, r * 0.8, domeH, domeSegments, 1.18);
  const fin = finial(x, drumTop + domeH * 0.93, z, y1, r * 0.14, 4, true);
  return { body, dome, finial: fin };
}

/** Regular octagon outline of circumradius r centred on (x, z), flat sides facing the axes. */
export function octagon(x: number, z: number, r: number): XZ[] {
  return regularPolygon(x, z, r, 8, 22.5);
}
