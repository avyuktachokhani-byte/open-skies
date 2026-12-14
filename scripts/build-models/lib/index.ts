/**
 * Procedural-geometry library for the Open Skies model generators (aircraft and landmarks).
 *
 * - `vec`        3-vector maths, `fromBody` (simulation body frame -> glTF model frame)
 * - `curve`      pchip / piecewise-linear interpolation, spacing helpers
 * - `soup`       `Soup` triangle soup (tri / quad / grid / fan, translate / rotate / scale /
 *                mirror / flip, orientation helpers) and welding with crease-angle normals
 * - `primitives` box, tube / cylinder / cone, revolve, ellipsoid, loft, extrude, polygon
 * - `materials`  PBR palette definitions (aircraft + landmark palettes)
 * - `model`      `Model`: named node tree with pivots -> GLB via @gltf-transform/core
 *
 * Frame: glTF, right-handed, metres. The library itself is frame-agnostic except for
 * `extrude`, which extrudes an (x, z) outline along +Y (up). The aircraft generators put +Z
 * at the nose and +X on the left wing; other generators choose their own horizontal axes.
 */

export * from './vec';
export * from './curve';
export * from './soup';
export * from './primitives';
export * from './materials';
export * from './model';
