/**
 * Lifting surfaces (wings, tailplanes, fins, winglets, struts, pylons, propeller blades):
 * NACA 4-digit sections lofted through a list of stations, with hinged trailing-edge devices
 * (flaps, ailerons, elevators, rudders) cut out as separate closed bodies and optional
 * spoiler panels on the upper surface.
 *
 * Geometry is built for the LEFT side / as given; use `mirrorDevice` + `mirrorParts` for the
 * right side.
 */

import { uniqueSorted } from '../../lib/curve';
import { loft } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import { add, cross, DEG, lerp, mix, normalize, scale, sub, type V3 } from '../../lib/vec';

export interface SurfaceStation {
  /** Spanwise parameter used to place devices (e.g. distance from the centreline, m). Must increase. */
  s: number;
  /** Leading-edge point. */
  le: V3;
  chord: number;
  /** Thickness / chord. */
  tc: number;
  /** Incidence, degrees, positive = leading edge toward `up`. */
  twistDeg?: number;
  /** Maximum camber / chord (at 40 % chord). */
  camber?: number;
  /** "Upper surface" direction; default: perpendicular to the leading-edge path and to Z. */
  up?: V3;
}

export interface DeviceSpec {
  node: string;
  from: number;
  to: number;
  /**
   * 'trailing' (default): the device runs from the hinge line to the trailing edge (flap,
   * aileron, elevator, rudder). 'leading': it runs from the leading edge back to the hinge line
   * (leading-edge flap); its hinge must be a constant chord fraction (no `hingeFrom`).
   */
  edge?: 'trailing' | 'leading';
  /** Hinge line as a chord fraction (at the `to` end when `hingeFrom` is given). */
  hinge: number;
  /**
   * Hinge chord fraction at the `from` end, when the hinge line is not a constant-percentage
   * line (e.g. a constant-chord inboard flap on a tapered wing); linear in between.
   */
  hingeFrom?: number;
  /**
   * -1 (default for trailing-edge devices): the rotation axis points from the outboard end of
   * the hinge to the inboard end, so a positive angle lowers the trailing edge of a left-hand
   * surface. +1 reverses it (rudder: a positive angle swings the trailing edge to the right).
   * Leading-edge devices default to +1: the axis points outboard and a positive angle lowers
   * the leading edge.
   */
  sense?: 1 | -1;
  /** Gap between the device and its cut-out, m (default 0.012). */
  gap?: number;
  /** Pivot offset below the chord line as a fraction of the local chord (dropped-hinge flaps). */
  drop?: number;
  material?: string;
}

export interface SpoilerSpec {
  node: string;
  from: number;
  to: number;
  /** Chord fractions of the panel's hinge (front) and trailing edge. */
  c0: number;
  c1: number;
  /** Height of the panel skin above the wing skin, m. */
  lift: number;
  material?: string;
}

export interface SurfaceOptions {
  stations: readonly SurfaceStation[];
  material: string;
  /** Material of the leading-edge strip (default: same as `material`). */
  leMaterial?: string;
  /** Chord fraction covered by the leading-edge strip (default 0.06). */
  leFraction?: number;
  devices?: readonly DeviceSpec[];
  spoilers?: readonly SpoilerSpec[];
  chordGrid?: readonly number[];
  capRoot?: boolean;
  capTip?: boolean;
}

export interface BuiltDevice {
  node: string;
  parts: Map<string, Soup>;
  /** Hinge-line midpoint (the node origin). */
  pivot: V3;
  /**
   * Unit rotation axis along the hinge line. A positive right-handed rotation about it lowers
   * the trailing edge of a trailing-edge device (`sense` -1), swings a rudder's trailing edge
   * to the right (`sense` +1), lowers the leading edge of a leading-edge device, or raises a
   * spoiler panel.
   */
  axis: V3;
}

export interface BuiltSurface {
  fixed: Map<string, Soup>;
  devices: BuiltDevice[];
  /** Point on the skin: spanwise parameter, chord fraction, upper (+1) or lower (-1) side. */
  point: (s: number, c: number, side: 1 | -1) => V3;
  /** Section "up" direction at s. */
  up: (s: number) => V3;
  /** Local chord at s. */
  chord: (s: number) => number;
}

const DEFAULT_CHORD_GRID = [0, 0.006, 0.025, 0.06, 0.12, 0.2, 0.3, 0.42, 0.55, 0.68, 0.8, 0.9, 1];

function thickness(c: number, tc: number): number {
  return 5 * tc * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1036 * c * c * c * c);
}

function camberLine(c: number, m: number): number {
  const p = 0.4;
  if (m === 0) return 0;
  return c < p ? (m / (p * p)) * (2 * p * c - c * c) : (m / ((1 - p) * (1 - p))) * (1 - 2 * p + 2 * p * c - c * c);
}

interface Section {
  le: V3;
  chord: number;
  tc: number;
  twist: number;
  camber: number;
  up: V3;
}

function push(map: Map<string, Soup>, key: string): Soup {
  let s = map.get(key);
  if (!s) {
    s = new Soup();
    map.set(key, s);
  }
  return s;
}

export function buildSurface(options: SurfaceOptions): BuiltSurface {
  const st = options.stations;
  if (st.length < 2) throw new Error('a surface needs at least two stations');
  const ups: V3[] = st.map((station, i) => {
    if (station.up) return normalize(station.up);
    const a = st[Math.max(0, i - 1)].le;
    const b = st[Math.min(st.length - 1, i + 1)].le;
    const t: V3 = [b[0] - a[0], b[1] - a[1], 0];
    return normalize(cross(t, [0, 0, -1]));
  });

  const sectionAt = (s: number): Section => {
    let i = 0;
    while (i < st.length - 2 && s > st[i + 1].s) i++;
    const a = st[i];
    const b = st[i + 1];
    const t = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s)));
    return {
      le: lerp(a.le, b.le, t),
      chord: mix(a.chord, b.chord, t),
      tc: mix(a.tc, b.tc, t),
      twist: mix(a.twistDeg ?? 0, b.twistDeg ?? 0, t) * DEG,
      camber: mix(a.camber ?? 0, b.camber ?? 0, t),
      up: normalize(lerp(ups[i], ups[i + 1], t)),
    };
  };

  const pointOn = (sec: Section, c: number, side: 1 | -1, lift = 0): V3 => {
    const back: V3 = [0, 0, -1];
    const cAxis = sub(scale(back, Math.cos(sec.twist)), scale(sec.up, Math.sin(sec.twist)));
    const tAxis = add(scale(sec.up, Math.cos(sec.twist)), scale(back, Math.sin(sec.twist)));
    const y = camberLine(c, sec.camber) + side * thickness(c, sec.tc);
    return add(sec.le, add(scale(cAxis, c * sec.chord), scale(tAxis, y * sec.chord + lift)));
  };

  const allDevices = options.devices ?? [];
  /** Trailing-edge devices (every device of the civil types). */
  const devices = allDevices.filter((d) => (d.edge ?? 'trailing') === 'trailing');
  const leDevices = allDevices.filter((d) => d.edge === 'leading');
  for (const d of leDevices) {
    if (d.hingeFrom !== undefined) throw new Error(`${d.node}: a leading-edge device needs a constant hinge line`);
  }
  const spoilers = options.spoilers ?? [];
  const grid = uniqueSorted([...(options.chordGrid ?? DEFAULT_CHORD_GRID), ...allDevices.map((d) => d.hinge)]);
  const n = grid.length - 1;
  /** Local hinge chord fraction of a device at spanwise position s. */
  const hingeAt = (d: DeviceSpec, s: number): number =>
    d.hingeFrom === undefined ? d.hinge : mix(d.hingeFrom, d.hinge, Math.min(1, Math.max(0, (s - d.from) / (d.to - d.from))));
  /**
   * Chord fractions of the grid lines at spanwise position s. The grid line of a device with a
   * varying hinge (`hingeFrom`) follows its hinge line; the lines either side of it are spread
   * piecewise-linearly, so every section keeps the same number of grid lines.
   */
  const chordsAt = (s: number): number[] => {
    const anchors: [number, number][] = [[0, 0]];
    for (const d of allDevices) {
      if (s < d.from - 1e-9 || s > d.to + 1e-9) continue;
      const local = hingeAt(d, s);
      const same = anchors.find((a) => Math.abs(a[0] - d.hinge) < 1e-9);
      if (same && Math.abs(same[1] - local) > 1e-6) throw new Error(`devices disagree about the hinge line at s = ${s}`);
      if (!same) anchors.push([d.hinge, local]);
    }
    if (anchors.every(([g, c]) => g === c)) return grid;
    anchors.push([1, 1]);
    anchors.sort((a, b) => a[0] - b[0]);
    return grid.map((g) => {
      let i = 0;
      while (i < anchors.length - 2 && g > anchors[i + 1][0]) i++;
      const [g0, c0] = anchors[i];
      const [g1, c1] = anchors[i + 1];
      return c0 + ((g - g0) / (g1 - g0)) * (c1 - c0);
    });
  };
  const indexOfChord = (c: number): number => grid.findIndex((g) => Math.abs(g - c) < 1e-6);
  const sMin = st[0].s;
  const sMax = st[st.length - 1].s;
  const breaks = uniqueSorted([
    ...st.map((x) => x.s),
    ...allDevices.flatMap((d) => [d.from, d.to]),
    ...spoilers.flatMap((d) => [d.from, d.to]),
  ]).filter((s) => s >= sMin - 1e-9 && s <= sMax + 1e-9);

  const sections = breaks.map(sectionAt);
  const upper = sections.map((sec, b) => chordsAt(breaks[b]).map((c) => pointOn(sec, c, 1)));
  const lower = sections.map((sec, b) => chordsAt(breaks[b]).map((c) => pointOn(sec, c, -1)));

  const fixed = new Map<string, Soup>();
  const leMaterial = options.leMaterial ?? options.material;
  const leFraction = options.leFraction ?? 0.06;
  const skinMaterial = (k: number): string => ((grid[k] + grid[k + 1]) / 2 < leFraction ? leMaterial : options.material);

  const deviceOf = (i: number): DeviceSpec | undefined => {
    const mid = (breaks[i] + breaks[i + 1]) / 2;
    return devices.find((d) => mid > d.from && mid < d.to);
  };
  const hingeIndex = (i: number): number => {
    const d = deviceOf(i);
    return d ? indexOfChord(d.hinge) : n;
  };
  const leDeviceOf = (i: number): DeviceSpec | undefined => {
    const mid = (breaks[i] + breaks[i + 1]) / 2;
    return leDevices.find((d) => mid > d.from && mid < d.to);
  };
  /** First chord index of the fixed structure (0, or the hinge of a leading-edge device). */
  const leIndex = (i: number): number => {
    const d = leDeviceOf(i);
    return d ? indexOfChord(d.hinge) : 0;
  };

  /** Section wall between chord indices k0..k1 at break b; faces -span when `towardRoot`. */
  const wall = (into: Soup, b: number, k0: number, k1: number, towardRoot: boolean): void => {
    for (let k = k0; k < k1; k++) {
      if (towardRoot) into.quad(upper[b][k], upper[b][k + 1], lower[b][k + 1], lower[b][k]);
      else into.quad(upper[b][k], lower[b][k], lower[b][k + 1], upper[b][k + 1]);
    }
  };

  const built = new Map<string, BuiltDevice>();
  // Each device is its own watertight body, set back from its cut-out by a small gap.
  for (const d of devices) {
    const gap = d.gap ?? 0.012;
    const spans = [d.from + gap, ...breaks.filter((s) => s > d.from + gap + 1e-6 && s < d.to - gap - 1e-6), d.to - gap];
    const secs = spans.map(sectionAt);
    const chords = secs.map((sec, j) => {
      const first = hingeAt(d, spans[j]) + gap / sec.chord;
      return [first, ...chordsAt(spans[j]).filter((c) => c > first + 1e-3)];
    });
    if (chords.some((c) => c.length !== chords[0].length)) throw new Error(`${d.node}: a grid line crosses the hinge gap`);
    const up = secs.map((sec, j) => chords[j].map((c) => pointOn(sec, c, 1)));
    const low = secs.map((sec, j) => chords[j].map((c) => pointOn(sec, c, -1)));
    const m = chords[0].length - 1;
    const body = new Soup();
    const end = (j: number, towardRoot: boolean): void => {
      for (let k = 0; k < m; k++) {
        if (towardRoot) body.quad(up[j][k], up[j][k + 1], low[j][k + 1], low[j][k]);
        else body.quad(up[j][k], low[j][k], low[j][k + 1], up[j][k + 1]);
      }
    };
    for (let j = 0; j + 1 < spans.length; j++) {
      for (let k = 0; k < m; k++) {
        body.quad(up[j][k], up[j + 1][k], up[j + 1][k + 1], up[j][k + 1]);
        body.quad(low[j][k + 1], low[j + 1][k + 1], low[j + 1][k], low[j][k]);
      }
      // Front wall, facing forward.
      body.quad(up[j][0], low[j][0], low[j + 1][0], up[j + 1][0]);
    }
    end(0, true);
    end(spans.length - 1, false);
    const hinge = (s: number): V3 => {
      const sec = sectionAt(s);
      const c = hingeAt(d, s);
      const midPoint = scale(add(pointOn(sec, c, 1), pointOn(sec, c, -1)), 0.5);
      return sub(midPoint, scale(sec.up, (d.drop ?? 0) * sec.chord));
    };
    const h0 = hinge(d.from);
    const h1 = hinge(d.to);
    built.set(d.node, {
      node: d.node,
      parts: new Map([[d.material ?? options.material, body]]),
      pivot: scale(add(h0, h1), 0.5),
      axis: scale(normalize(sub(h1, h0)), d.sense ?? -1),
    });
  }

  // Leading-edge devices: from the leading edge back to the hinge line, less the gap.
  for (const d of leDevices) {
    const gap = d.gap ?? 0.012;
    const spans = [d.from + gap, ...breaks.filter((s) => s > d.from + gap + 1e-6 && s < d.to - gap - 1e-6), d.to - gap];
    const secs = spans.map(sectionAt);
    const chords = secs.map((sec, j) => {
      const last = d.hinge - gap / sec.chord;
      return [...chordsAt(spans[j]).filter((c) => c < last - 1e-3), last];
    });
    if (chords.some((c) => c.length !== chords[0].length)) throw new Error(`${d.node}: a grid line crosses the hinge gap`);
    const up = secs.map((sec, j) => chords[j].map((c) => pointOn(sec, c, 1)));
    const low = secs.map((sec, j) => chords[j].map((c) => pointOn(sec, c, -1)));
    const m = chords[0].length - 1;
    const body = new Soup();
    const end = (j: number, towardRoot: boolean): void => {
      for (let k = 0; k < m; k++) {
        if (towardRoot) body.quad(up[j][k], up[j][k + 1], low[j][k + 1], low[j][k]);
        else body.quad(up[j][k], low[j][k], low[j][k + 1], up[j][k + 1]);
      }
    };
    for (let j = 0; j + 1 < spans.length; j++) {
      for (let k = 0; k < m; k++) {
        body.quad(up[j][k], up[j + 1][k], up[j + 1][k + 1], up[j][k + 1]);
        body.quad(low[j][k + 1], low[j + 1][k + 1], low[j + 1][k], low[j][k]);
      }
      // Rear wall, facing aft.
      body.quad(up[j][m], up[j + 1][m], low[j + 1][m], low[j][m]);
    }
    end(0, true);
    end(spans.length - 1, false);
    const hinge = (s: number): V3 => {
      const sec = sectionAt(s);
      return scale(add(pointOn(sec, d.hinge, 1), pointOn(sec, d.hinge, -1)), 0.5);
    };
    const h0 = hinge(d.from);
    const h1 = hinge(d.to);
    built.set(d.node, {
      node: d.node,
      parts: new Map([[d.material ?? options.material, body]]),
      pivot: scale(add(h0, h1), 0.5),
      axis: scale(normalize(sub(h1, h0)), d.sense ?? 1),
    });
  }

  for (let i = 0; i + 1 < breaks.length; i++) {
    const kh = hingeIndex(i);
    const kl = leIndex(i);
    // Fixed skin: upper LE -> hinge, lower hinge -> LE.
    for (let k = kl; k < kh; k++) {
      const m = push(fixed, skinMaterial(k));
      m.quad(upper[i][k], upper[i + 1][k], upper[i + 1][k + 1], upper[i][k + 1]);
      m.quad(lower[i][k + 1], lower[i + 1][k + 1], lower[i + 1][k], lower[i][k]);
    }
    if (deviceOf(i)) {
      // Rear wall of the fixed structure, facing aft.
      push(fixed, options.material).quad(upper[i][kh], upper[i + 1][kh], lower[i + 1][kh], lower[i][kh]);
    }
    if (kl > 0) {
      // Front wall of the fixed structure behind a leading-edge device, facing forward.
      push(fixed, options.material).quad(upper[i][kl], lower[i][kl], lower[i + 1][kl], upper[i + 1][kl]);
    }
    // Side walls of the notch where neighbouring segments end at different chord positions.
    if (i + 2 < breaks.length) {
      const next = hingeIndex(i + 1);
      if (kh > next) wall(push(fixed, options.material), i + 1, next, kh, false);
      if (next > kh) wall(push(fixed, options.material), i + 1, kh, next, true);
      const nextLe = leIndex(i + 1);
      if (kl < nextLe) wall(push(fixed, options.material), i + 1, kl, nextLe, false);
      if (nextLe < kl) wall(push(fixed, options.material), i + 1, nextLe, kl, true);
    }
  }
  if (options.capRoot ?? true) wall(push(fixed, options.material), 0, leIndex(0), hingeIndex(0), true);
  if (options.capTip ?? true) {
    wall(push(fixed, options.material), breaks.length - 1, leIndex(breaks.length - 2), hingeIndex(breaks.length - 2), false);
  }

  for (const sp of spoilers) {
    const idx = breaks.map((s, i) => (s >= sp.from - 1e-6 && s <= sp.to + 1e-6 ? i : -1)).filter((i) => i >= 0);
    const rings = idx.map((b) => [
      pointOn(sections[b], sp.c0, 1, sp.lift),
      pointOn(sections[b], sp.c1, 1, sp.lift),
      pointOn(sections[b], sp.c1, 1, -0.02),
      pointOn(sections[b], sp.c0, 1, -0.02),
    ]);
    const body = loft(rings, { capStart: true, capEnd: true });
    const first = idx[0];
    const last = idx[idx.length - 1];
    const h0 = pointOn(sections[first], sp.c0, 1, 0);
    const h1 = pointOn(sections[last], sp.c0, 1, 0);
    built.set(sp.node, {
      node: sp.node,
      parts: new Map([[sp.material ?? options.material, body]]),
      pivot: scale(add(h0, h1), 0.5),
      axis: normalize(sub(h1, h0)),
    });
  }

  return {
    fixed,
    devices: [...built.values()],
    point: (s, c, side) => pointOn(sectionAt(s), c, side),
    up: (s) => sectionAt(s).up,
    chord: (s) => sectionAt(s).chord,
  };
}

/** Mirror image of a device for the right-hand side (`_l` -> `_r` in the node name). */
export function mirrorDevice(d: BuiltDevice, node: string): BuiltDevice {
  const parts = new Map<string, Soup>();
  for (const [k, s] of d.parts) parts.set(k, s.mirrored());
  return {
    node,
    parts,
    pivot: [-d.pivot[0], d.pivot[1], d.pivot[2]],
    // A mirrored rotation turns the other way: axis -> -mirror(axis).
    axis: [d.axis[0], -d.axis[1], -d.axis[2]],
  };
}
