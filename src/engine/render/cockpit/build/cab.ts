/**
 * The cab: floor, walls, roof, aft bulkhead and the glazing band around the front. The band's
 * 'glass' segments are left OPEN (the world drawn by Cesium shows through), 'post' segments are
 * solid pillars with depth, and every window gets a sill and a head ledge so the frames read as
 * structure rather than paper.
 */
import { ShapeUtils, Vector2 } from 'three';
import type { BandSegment, CabSpec, HalfBand, P3 } from '../layouts/types';
import type { MeshKit } from './kit';

export interface FullBand {
  sill: P3[];
  head: P3[];
  segments: BandSegment[];
}

const mirror = (p: P3): P3 => [-p[0], p[1], p[2]];

/** Mirrors the left half of a band into a full band, left-aft round the nose to right-aft. */
export function mirrorBand(half: HalfBand): FullBand {
  const n = half.sill.length;
  if (half.head.length !== n || half.segments.length !== n - 1) {
    throw new Error('A half band needs one head point per sill point and one segment between each pair.');
  }
  const last = half.sill[n - 1];
  if (half.centre === 'glass') {
    if (Math.abs(last[0]) > 1e-6 || Math.abs(half.head[n - 1][0]) > 1e-6) {
      throw new Error('A one-piece windscreen band must end on the centreline.');
    }
    return {
      sill: [...half.sill, ...half.sill.slice(0, n - 1).reverse().map(mirror)],
      head: [...half.head, ...half.head.slice(0, n - 1).reverse().map(mirror)],
      segments: [...half.segments, ...[...half.segments].reverse()],
    };
  }
  return {
    sill: [...half.sill, ...[...half.sill].reverse().map(mirror)],
    head: [...half.head, ...[...half.head].reverse().map(mirror)],
    segments: [...half.segments, 'post', ...[...half.segments].reverse()],
  };
}

function sub(a: P3, b: P3): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: P3, b: P3): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalise(a: P3): [number, number, number] {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}

function add(a: P3, b: P3, scale = 1): P3 {
  return [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
}

/** Adds a planar polygon lying in a plane of constant `axis` coordinate, triangulated properly (it may be concave). */
function flatPolygon(kit: MeshKit, points: readonly P3[], axis: 'y' | 'z'): void {
  const contour = points.map((p) => (axis === 'y' ? new Vector2(p[0], p[2]) : new Vector2(p[0], p[1])));
  const triangles = ShapeUtils.triangulateShape(contour, []);
  for (const [a, b, c] of triangles) {
    kit.tri(points[a], points[b], points[c]);
  }
}

/** Builds the cab into the kit. @returns the full (mirrored) band, for tests. */
export function buildCab(kit: MeshKit, cab: CabSpec): FullBand {
  const band = mirrorBand(cab.band);
  const { sill, head, segments } = band;
  const n = sill.length;
  const floor = sill.map((p): P3 => [p[0] * cab.floorInset, cab.floorY, p[2]]);
  const roof = head.map((p): P3 => [p[0] * cab.roofInset, cab.roofY, p[2]]);

  let minZ = Infinity;
  let maxZ = -Infinity;
  let midY = 0;
  for (let i = 0; i < n; i += 1) {
    minZ = Math.min(minZ, sill[i][2], head[i][2]);
    maxZ = Math.max(maxZ, sill[i][2], head[i][2]);
    midY += (sill[i][1] + head[i][1]) / (2 * n);
  }
  const interior: P3 = [0, midY, (minZ + maxZ) / 2];
  const depth = cab.frameDepth;

  for (let i = 0; i < n - 1; i += 1) {
    const s0 = sill[i];
    const s1 = sill[i + 1];
    const h0 = head[i];
    const h1 = head[i + 1];
    const mid: P3 = [(s0[0] + s1[0] + h0[0] + h1[0]) / 4, (s0[1] + s1[1] + h0[1] + h1[1]) / 4, (s0[2] + s1[2] + h0[2] + h1[2]) / 4];
    let inward = normalise(cross(sub(s1, s0), sub(h0, s0)));
    const toInterior = sub(interior, mid);
    if (inward[0] * toInterior[0] + inward[1] * toInterior[1] + inward[2] * toInterior[2] < 0) {
      inward = [-inward[0], -inward[1], -inward[2]];
    }
    const s0i = add(s0, inward, depth);
    const s1i = add(s1, inward, depth);
    const h0i = add(h0, inward, depth);
    const h1i = add(h1, inward, depth);

    // Walls below the sill and above the head (a bubble canopy has none above).
    kit.color(cab.colors.wall).quad(s0, s1, floor[i + 1], floor[i]);
    if (cab.openRoof !== true) {
      kit.color(cab.colors.roof).quad(h0, h1, roof[i + 1], roof[i]);
    }

    kit.color(cab.colors.frame);
    if (segments[i] === 'post') {
      kit.quad(s0i, s1i, h1i, h0i);
      kit.quad(s0, s0i, h0i, h0);
      kit.quad(s1, s1i, h1i, h1);
      kit.quad(s0, s1, s1i, s0i);
      kit.quad(h0, h1, h1i, h0i);
    } else {
      // Window: sill and head ledges (no head ledge under a frameless bubble).
      kit.quad(s0, s1, s1i, s0i);
      if (cab.headFrame !== false) {
        kit.quad(h0, h1, h1i, h0i);
      }
    }
  }

  // Roof and floor plates, and the aft bulkhead (up to the sill only under a bubble canopy).
  if (cab.openRoof !== true) {
    kit.color(cab.colors.roof);
    flatPolygon(kit, roof, 'y');
  }
  kit.color(cab.colors.floor);
  flatPolygon(kit, floor, 'y');
  kit.color(cab.colors.aft);
  if (cab.openRoof === true) {
    flatPolygon(kit, [floor[0], sill[0], sill[n - 1], floor[n - 1]], 'z');
  } else {
    flatPolygon(kit, [floor[0], sill[0], head[0], roof[0], roof[n - 1], head[n - 1], sill[n - 1], floor[n - 1]], 'z');
  }
  return band;
}
