/**
 * What a cockpit layout describes. Everything is in the COCKPIT FRAME (frames.ts): metres,
 * origin on the centreline at the pilot's eye station and height, x right, y up, z aft.
 *
 * A layout is data plus one `build` function that adds the static structure (panel, glareshield,
 * pedestal, seats...) through the geometry kit. The builder (build/buildCockpit.ts) adds:
 *   - the cab: floor, walls, roof and the glazing band whose 'glass' segments stay OPEN so the
 *     world Cesium draws shows through them, and whose 'post' segments are solid pillars;
 *   - instrument surfaces: one canvas texture each, painted by a painter, mapped onto faces;
 *   - moving parts: a pivot and a chain of motions driven by the pilot's controls;
 *   - labels (placards) drawn into one shared texture.
 */
import type { AircraftId } from '@/sim/types';
import type { MeshKit } from '../build/kit';

export type P3 = readonly [number, number, number];

/** A planar rectangle in the cockpit: `normal = right x up` faces the pilot. */
export interface Facet {
  centre: P3;
  /** Unit vector along the facet's width. */
  right: P3;
  /** Unit vector along the facet's height. */
  up: P3;
  width: number;
  height: number;
}

/** Point on a facet: `u` metres to the right of its centre, `v` metres up, `w` metres out of it towards the pilot. */
export function facetPoint(facet: Facet, u: number, v: number, w = 0): [number, number, number] {
  const n = facetNormal(facet);
  return [
    facet.centre[0] + facet.right[0] * u + facet.up[0] * v + n[0] * w,
    facet.centre[1] + facet.right[1] * u + facet.up[1] * v + n[1] * w,
    facet.centre[2] + facet.right[2] * u + facet.up[2] * v + n[2] * w,
  ];
}

export function facetNormal(facet: Facet): [number, number, number] {
  const [rx, ry, rz] = facet.right;
  const [ux, uy, uz] = facet.up;
  return [ry * uz - rz * uy, rz * ux - rx * uz, rx * uy - ry * ux];
}

/** Builds a facet from its centre, a yaw (rotation about +y, positive turns its face to the right) and a tilt back from vertical. */
export function makeFacet(centre: P3, width: number, height: number, yawDeg = 0, tiltBackDeg = 0): Facet {
  const yaw = (yawDeg * Math.PI) / 180;
  const tilt = (tiltBackDeg * Math.PI) / 180;
  // Untilted, unturned facet: right = +x, up = +y, normal = +z (towards the pilot).
  const right: P3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  // Tilting back moves the top edge forward (-z) along the facet's own forward direction.
  const forward: P3 = [-Math.sin(yaw), 0, -Math.cos(yaw)];
  const up: P3 = [forward[0] * Math.sin(tilt), Math.cos(tilt), forward[2] * Math.sin(tilt)];
  return { centre, right, up, width, height };
}

// ---------------------------------------------------------------------------------------------
// Cab
// ---------------------------------------------------------------------------------------------

export type BandSegment = 'glass' | 'post';

/**
 * The glazing band, written for the LEFT half from the aft end of the cab forward to the
 * centreline; the builder mirrors it. Consecutive points bound a segment.
 */
export interface HalfBand {
  /** Lower window line (sill) points, aft to centre. */
  sill: P3[];
  /** Upper window line (head) points, one per sill point. */
  head: P3[];
  /** One per segment (points - 1). */
  segments: BandSegment[];
  /**
   * What spans the centreline: 'post' (a centre pillar between the last left point and its
   * mirror) or 'glass' (one-piece windscreen: the last left point must then be ON the centreline).
   */
  centre: BandSegment;
}

export interface CabSpec {
  band: HalfBand;
  /** Depth of pillars and window frames into the cockpit, metres. */
  frameDepth: number;
  /** Height of the floor and its inset (the floor line is the sill's x scaled by this). */
  floorY: number;
  floorInset: number;
  /** Height of the roof and its inset (the roof edge is the head's x scaled by this). */
  roofY: number;
  roofInset: number;
  /**
   * Bubble canopy: no roof plate and no wall above the head line, so the sky shows through the
   * open top (fighters). The band's head line is then the canopy's highest frame line.
   */
  openRoof?: boolean;
  /**
   * Draw the head ledge, the frame along the top of the glazing (default true). False for a
   * frameless one-piece bubble (F-16C, F-35A): no frame then runs across the view overhead.
   */
  headFrame?: boolean;
  colors: {
    wall: number;
    frame: number;
    roof: number;
    floor: number;
    /** The aft bulkhead. */
    aft: number;
  };
}

// ---------------------------------------------------------------------------------------------
// Instruments
// ---------------------------------------------------------------------------------------------

/** What a pilot reads off an instrument face (spec "Views": the required instruments). */
export type InstrumentRole =
  | 'attitude'
  | 'airspeed'
  | 'altitude'
  | 'verticalSpeed'
  | 'heading'
  | 'engine'
  | 'flaps'
  | 'gear';

export const REQUIRED_ROLES: readonly InstrumentRole[] = [
  'attitude',
  'airspeed',
  'altitude',
  'verticalSpeed',
  'heading',
  'engine',
  'flaps',
  'gear',
];

/** Painters (instruments/painters/*): each draws every face of a surface it knows by face id. */
export type PainterId = 'analog' | 'g1000' | 'airbus' | 'boeing' | 'fighter' | 'flanker';

export interface FaceSpec {
  /** What the painter draws there (e.g. 'asi', 'pfd', 'ewd'). */
  id: string;
  roles: readonly InstrumentRole[];
  /** Pixel rectangle on the surface canvas: x, y, width, height. */
  rect: readonly [number, number, number, number];
  /** Where it is in the cockpit: a facet, the centre on it (u, v) and the size, metres. */
  facet: Facet;
  u: number;
  v: number;
  width: number;
  height: number;
  /** 'circle' for round analog dials (drawn as a disc), else a rectangle. */
  shape: 'rect' | 'circle';
}

export interface SurfaceSpec {
  id: string;
  painter: PainterId;
  /** Canvas size, pixels. */
  canvasWidth: number;
  canvasHeight: number;
  /** Refresh rate, Hz (the picture is redrawn only when the readings change). */
  hz: number;
  faces: FaceSpec[];
  /**
   * A see-through surface (HUD combiner): the painter draws only the symbology on a cleared
   * canvas and the world shows through everywhere else.
   */
  transparent?: boolean;
}

/**
 * Helmet-mounted display: symbology drawn in the pilot's view wherever the head turns (F-35A).
 * One transparent face, `widthDeg` x `heightDeg` of the view, centred ahead of the eyes.
 */
export interface HmdSpec {
  painter: PainterId;
  /** Painter face id. */
  face: string;
  canvasWidth: number;
  canvasHeight: number;
  hz: number;
  widthDeg: number;
  heightDeg: number;
}

// ---------------------------------------------------------------------------------------------
// Moving parts
// ---------------------------------------------------------------------------------------------

/** Control positions the moving parts follow (engine.controls). */
export interface ControlPositions {
  /** -1..1, + = stick / yoke back. */
  pitch: number;
  /** -1..1, + = roll right. */
  roll: number;
  /** -1..1, + = right pedal forward. */
  yaw: number;
  /** 0..1. */
  throttle: number;
  /** Selected flap detent, index into AircraftSpec.flaps. */
  flapIndex: number;
  gearDown: boolean;
  /** 0..1 speedbrake lever. */
  speedbrake: number;
  /** 0..1 wheel brakes (toe brakes). */
  brake: number;
}

export interface Motion {
  type: 'rotate' | 'translate';
  /** Unit axis in the part's parent frame (rotation: right-hand rule). */
  axis: P3;
  /** Radians (rotate) or metres (translate) for the given control positions. */
  amount: (controls: ControlPositions) => number;
}

/** Mechanical controls the spec requires the pilot to see move. */
export type PartRole = 'pitchRoll' | 'pedals' | 'throttle' | 'flapLever' | 'gearLever' | 'speedbrake' | 'mixture';

export interface PartSpec {
  id: string;
  role: PartRole;
  /** Where the part hinges, cockpit frame. */
  pivot: P3;
  /**
   * Motions applied in order, each in the frame left by the previous one (e.g. a yoke: slide
   * along its column, then turn about it).
   */
  motions: Motion[];
  /** Adds the part's geometry, relative to its pivot (the kit's origin is the pivot). */
  build: (kit: MeshKit) => void;
}

// ---------------------------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------------------------

export interface LabelSpec {
  text: string;
  facet: Facet;
  u: number;
  v: number;
  /** Cap height of the text, metres. */
  height: number;
  /** CSS colour of the text (drawn on a transparent background). */
  color: string;
  /** Optional box behind the text (CSS colour). */
  background?: string;
  bold?: boolean;
}

// ---------------------------------------------------------------------------------------------
// The layout
// ---------------------------------------------------------------------------------------------

export interface CockpitLayout {
  aircraft: AircraftId;
  /** One line for the credits: what was modelled and from which references. */
  description: string;
  /** Short statement of the instrument fit, e.g. "classic six-pack". */
  instrumentFit: string;
  cab: CabSpec;
  /** Static structure: panel, glareshield, consoles, pedestal, seats, visible airframe outside. */
  build: (kit: MeshKit) => void;
  surfaces: SurfaceSpec[];
  parts: PartSpec[];
  labels: LabelSpec[];
  /** Neutral head pitch for this cockpit, radians (negative looks down): the panel and the view ahead both fit. */
  restLookPitch: number;
  /** Helmet-mounted display, drawn in view (types without a HUD). */
  hmd?: HmdSpec;
}
