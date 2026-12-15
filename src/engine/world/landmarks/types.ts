/**
 * The shape of one entry of the landmark model manifest (src/data/landmarkModels.ts, generated
 * by scripts/build-models/landmarks). Pure types; imported by the generator with a relative
 * path, so nothing here may use the `@/` alias.
 *
 * Model frame: see shapes.ts (glTF: +Y up, +Z toward headingDeg, +X to the left of it, metres,
 * origin on the ground at the anchor).
 */
import type { CollisionShape, ShapeVec2, ShapeVec3 } from './shapes';

export interface LandmarkAnchor {
  /** Degrees, WGS84. */
  latDeg: number;
  lonDeg: number;
}

/** How several terrain samples become one ground height. */
export type GroundRule = 'min' | 'median' | 'mean';

/** Where the ground under (part of) a model is measured and which model height goes on it. */
export interface GroundSampling {
  /** Model-frame (x, z) points at which the terrain height is read. At least one. */
  samples: readonly ShapeVec2[];
  /**
   * 'min' keeps every sample point covered (nothing floats; on a slope the model sinks into
   * the high side); 'median' ignores a few odd samples (a mound in the elevation data next to
   * the structure); 'mean' averages.
   */
  rule: GroundRule;
  /** Model y that is put on the measured ground (0 when the model's base is at its origin). */
  baseY: number;
}

/**
 * A top-level node of the model that is set on its own ground: a complex of buildings on
 * uneven ground (the Giza pyramids) keeps each building on the terrain measured around it.
 * At run time the node, and every collision shape with `part` equal to `node`, is moved
 * vertically by (part ground - part.baseY) - (main ground - placement.baseY).
 */
export interface LandmarkPart extends GroundSampling {
  node: string;
}

export interface LandmarkPlacement extends GroundSampling {
  parts: readonly LandmarkPart[];
}

/**
 * A footprint in which OpenStreetMap buildings are suppressed (our model replaces them), in
 * model-frame (x, z) metres.
 */
export type LandmarkExclusion =
  | { kind: 'circle'; centre: ShapeVec2; radiusM: number }
  | { kind: 'polygon'; points: readonly ShapeVec2[] };

/**
 * A place where the elevation data is wrong for the model and is replaced (src/engine/world/
 * terrain/overrides.ts), in the model frame: the outline (x, z metres, as for exclusions), the
 * height of the surface inside it in metres above mean sea level, and how it is made:
 *   'flatten'  exactly that height inside (a mound in the data under a building removed);
 *   'raise'    land below that height is raised to it (land the data is missing).
 * It fades out over `blendM` metres outside the outline. The landmarks layer registers the
 * zones with the TerrainStore, so the drawn terrain and the collision heights both change.
 */
export interface LandmarkTerrainZone {
  shape: LandmarkExclusion;
  mode: 'flatten' | 'raise';
  heightMslM: number;
  blendM: number;
}

export interface LandmarkModelEntry {
  /** Same id as in src/data/landmarks.ts. */
  id: string;
  /** GLB path under the site root. */
  url: string;
  /** Geodetic position of the model origin. */
  anchor: LandmarkAnchor;
  /** True bearing of the model's +Z axis, degrees. */
  headingDeg: number;
  placement: LandmarkPlacement;
  /** Radius of a sphere about the origin that holds the whole model (any part offset aside), metres. */
  boundingRadiusM: number;
  /** Axis-aligned bounds of the model's vertices, model frame. */
  boundsMin: ShapeVec3;
  boundsMax: ShapeVec3;
  collision: readonly CollisionShape[];
  exclusion: readonly LandmarkExclusion[];
  /** Terrain overrides under and around the model (optional; most models need none). */
  terrain?: readonly LandmarkTerrainZone[];
  triangles: number;
  bytes: number;
  /** Nodes in the glTF scene. */
  nodes: number;
}
