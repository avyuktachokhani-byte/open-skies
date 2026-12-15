/**
 * LANDMARK MODELS: how to add one, preview it and verify it.
 * ===========================================================
 *
 * Every man-made landmark of src/data/landmarks.ts is a procedural model we build ourselves to
 * real dimensions, written as public/models/landmarks/<id>.glb and placed in the world by
 * src/engine/world/landmarks (loaded near the player, put on the terrain, collidable, OSM
 * buildings suppressed underneath). Natural landmarks are the real terrain: no model.
 *
 * 1. GATHER FACTS (before any geometry)
 *    - Published dimensions with URLs: height, footprint, spans, platform heights. These go in
 *      `sources` and `dimensions` (the tests measure the built GLB against them).
 *    - Position and orientation from open data. OpenStreetMap footprints are in the
 *      OpenFreeMap vector tiles (keyless): building parts with heights, bridge centre lines.
 *      Measure the structure's centre and the bearing of its main axis. Use the probe:
 *        npx tsx scripts/build-models/landmarks/probe.ts osm <lat> <lon> <radiusM> [layers]
 *      prints features in metres east / north of the point. Overpass is NOT reachable here.
 *    - Ground heights from the very terrain the game uses (AWS Terrain Tiles):
 *        npx tsx scripts/build-models/landmarks/probe.ts ground <lat> <lon> <headingDeg> x,z [x,z ...]
 *      prints the terrain height (MSL) at model-frame points. Use it to choose ground samples
 *      clear of the structure, and the relative base heights of parts on uneven ground. The
 *      elevation data is a surface model in many places: it can contain a mound where a big
 *      building stands. Sample around the structure, not on it.
 *
 * 2. WRITE scripts/build-models/landmarks/models/<id>.ts exporting `default` a
 *    `LandmarkDefinition` (below). The CLI finds every file in models/ by itself: there is no
 *    registry to edit. Copy one of the three reference models:
 *      eiffel-tower.ts        a lattice tower: legs as tapered prisms, platforms, arches
 *      pyramids-of-giza.ts    a complex on uneven ground: one `part` per building
 *      golden-gate-bridge.ts  a long structure over water: deck boxes, clear underneath
 *    MODEL FRAME (glTF): metres, +Y up, +Z toward `headingDeg` (true bearing), +X 90 degrees to
 *    the LEFT of +Z (heading 0: +Z north, +X WEST). Origin = `anchor`, on the ground
 *    (placement.baseY says which model height sits on the measured ground; usually 0).
 *    Pick the heading so the structure's main axis is +Z: then footprints are axis-aligned.
 *    The anchor is the structure's centre (or a natural reference point such as a bridge's
 *    mid-span); write in `anchorNote` why it differs from the list coordinate.
 *    GEOMETRY: use ../lib (Soup, box, tube, revolve, extrude, loft, Model) and ./parts
 *    (beam, lattice panels, stepped pyramids, ...). Rules:
 *      - <= 60 000 triangles, <= 1.5 MB, <= 64 nodes (enforced by the CLI and the tests).
 *      - PBR materials from a palette (lib/materials LANDMARK_PALETTE, or your own palette
 *        object in the model file); no textures.
 *      - Closed solids facing outward (preview culls back faces: holes = wrong winding).
 *      - Extend foundations 3-6 m BELOW y = baseY so a terrain a little lower than measured
 *        shows no gap.
 *      - Thin lattices read as dark lines from afar: suggest them with members of real-ish
 *        size, do not model every rivet.
 *    COLLISION: a short list of solids (../../src/engine/world/landmarks/shapes.ts): box (any
 *    orientation; `beamShape` for inclined members), cylinder, frustum, prism (convex,
 *    optionally tapered: pyramids, leaning legs), heightfield. Cover what an aircraft can hit,
 *    leave open what it can fly through (under a deck, through an arch). Tens of shapes, not
 *    hundreds. Shapes of a separately placed part carry `part: '<node>'`.
 *    EXCLUSION: polygons / circles (model frame) where OpenStreetMap buildings must vanish
 *    because the model replaces them. Cover the model's footprint and nothing else.
 *    TERRAIN (optional): where the elevation data itself is wrong under the model (a mound
 *    where the building stands, as at Giza), `terrain` zones flatten it to a level (metres
 *    above sea level, from the surrounding ground) with a blend band; the drawn terrain and
 *    the collision both change, and the placement samples read the corrected surface.
 *    PLACEMENT: `samples` (model-frame x, z) where the terrain is read when the model is
 *    placed, `rule` (min / median / mean), `baseY`. A complex on uneven ground lists `parts`:
 *    each top-level node with its own samples and baseY is moved onto its own ground.
 *
 * 3. BUILD AND LOOK
 *      npx tsx scripts/build-models/landmarks/index.ts <id> --preview /tmp/<you>/shots --collision
 *    writes public/models/landmarks/<id>.glb, regenerates src/data/landmarkModels.ts (all
 *    landmarks; a GLB of another landmark that no longer matches its definition is an error),
 *    checks budgets and `dimensions`, and renders previews: <id>-<view>.png of the model and
 *    <id>-collision-<view>.png of the collision solids (same framing, so compare them side by
 *    side). Views: --views front-quarter,side,top,front,rear,low-quarter,... (default
 *    front-quarter,side,top). Close-ups: npx tsx scripts/build-models/preview.ts <glb> --out
 *    <dir> --focus x,y,z,radius. READ the PNGs. Compare with photos you remember: proportions,
 *    silhouette, colours, orientation (the "top" view has +Z up the page and +X to the left).
 *
 * 4. VERIFY
 *      npx vitest run tests/unit/landmarks      (budgets, dimensions vs GLB, manifest = GLB,
 *                                                shapes valid, anchors near the list point)
 *      npx tsc --noEmit; npx eslint --max-warnings 0 scripts/build-models/landmarks
 *    Then in the app at the real place (dev server, `?e2e=1`): window.__openSkies.landmarks
 *    shows status, base height and visibility; window.__openSkies.ground.raycastDown(lat, lon,
 *    h) must hit 'landmarks'. Take a screenshot over the real terrain and imagery and look at
 *    it: sitting on the ground, right place, right orientation, right size against the
 *    satellite image. Add the id to the @live list in tests/e2e/landmarks.spec.ts.
 */
import type { Model } from '../lib/model';
import type { CollisionShape } from '../../../src/engine/world/landmarks/shapes';
import type { LandmarkAnchor, LandmarkExclusion, LandmarkPlacement, LandmarkTerrainZone } from '../../../src/engine/world/landmarks/types';

export type {
  BoxShape,
  CollisionShape,
  CylinderShape,
  FrustumShape,
  HeightfieldShape,
  PrismShape,
} from '../../../src/engine/world/landmarks/shapes';
export type {
  LandmarkAnchor,
  LandmarkExclusion,
  LandmarkPart,
  LandmarkPlacement,
  LandmarkTerrainZone,
} from '../../../src/engine/world/landmarks/types';

export interface SourceRef {
  label: string;
  url: string;
}

export type Axis = 'x' | 'y' | 'z';

/** How a published figure is measured on the built model (bounds of node subtrees in the model frame). */
export type DimensionMeasure =
  /** Size of the bounding box along an axis (whole model, or one node with its children). */
  | { kind: 'extent'; axis: Axis; node?: string }
  /** Highest coordinate along an axis (e.g. y = height above the origin). */
  | { kind: 'max'; axis: Axis; node?: string }
  /** Lowest coordinate along an axis. */
  | { kind: 'min'; axis: Axis; node?: string }
  /** Distance between the bounding-box centres of two nodes, along an axis or straight. */
  | { kind: 'distance'; nodes: [string, string]; axis?: Axis };

export interface PublishedDimension {
  /** What the figure is, e.g. 'height to the tip of the antenna'. */
  what: string;
  valueM: number;
  /** Allowed difference between the model and the figure, metres. */
  toleranceM: number;
  measure: DimensionMeasure;
  /** URL of the source of the figure (one of `sources`). */
  source: string;
}

export interface LandmarkDefinition {
  /** Id of the landmark in src/data/landmarks.ts (also the file name). */
  id: string;
  /** Where the model origin is. */
  anchor: LandmarkAnchor;
  /** Why the anchor is where it is, in particular when it is not the list coordinate. */
  anchorNote: string;
  /** True bearing of the model's +Z axis, degrees [0, 360). */
  headingDeg: number;
  /** How the heading was determined. */
  headingNote: string;
  /** Builds the geometry. Must be deterministic (same output bytes on every run). */
  build(): Model;
  /** Collision solids in the model frame. */
  collision: readonly CollisionShape[];
  /** Footprints where OpenStreetMap buildings are suppressed, model frame. */
  exclusion: readonly LandmarkExclusion[];
  /**
   * Optional terrain overrides, model frame: where the elevation data is wrong under the model
   * (a mound where the building stands, missing reclaimed land), the surface it gets instead.
   * Applied to the drawn terrain and the collision heights alike; the placement samples read the
   * overridden surface. Most models need none. See LandmarkTerrainZone.
   */
  terrain?: readonly LandmarkTerrainZone[];
  placement: LandmarkPlacement;
  /** Where the dimensions, positions and orientations come from. */
  sources: readonly SourceRef[];
  /** Published dimensions the built model must match (checked by the CLI and the tests). */
  dimensions: readonly PublishedDimension[];
}

/** Hard limits per landmark model. */
export const LANDMARK_BUDGET = {
  triangles: 60_000,
  bytes: 1_500_000,
  nodes: 64,
} as const;
