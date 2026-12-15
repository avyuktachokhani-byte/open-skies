/**
 * Discovery and validation of landmark definitions (models/<id>.ts), shared by the CLI and
 * the unit tests.
 */
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LANDMARKS_BY_ID } from '../../../src/data/landmarks';
import { ShapeSet, shapeProblems, type ShapeVec2 } from '../../../src/engine/world/landmarks/shapes';
import type { LandmarkModelEntry } from '../../../src/engine/world/landmarks/types';
import type { GlbSummary } from './measure';
import { LANDMARK_BUDGET, type LandmarkDefinition } from './types';

export const LANDMARKS_DIR = dirname(fileURLToPath(import.meta.url));
export const MODELS_DIR = join(LANDMARKS_DIR, 'models');
export const REPO_ROOT = join(LANDMARKS_DIR, '..', '..', '..');
export const GLB_DIR = join(REPO_ROOT, 'public', 'models', 'landmarks');
export const MANIFEST_PATH = join(REPO_ROOT, 'src', 'data', 'landmarkModels.ts');

/** Largest allowed distance between a model's anchor and the landmark's list coordinate. */
export const MAX_ANCHOR_OFFSET_M = 2000;

export function glbPath(id: string): string {
  return join(GLB_DIR, `${id}.glb`);
}

export function glbUrl(id: string): string {
  return `/models/landmarks/${id}.glb`;
}

/**
 * Ids of the definition files in models/, sorted. Files whose name starts with `_` are work in
 * progress and are ignored until they are renamed to `<id>.ts`.
 */
export function definitionIds(): string[] {
  return readdirSync(MODELS_DIR)
    .filter((f) => f.endsWith('.ts') && !f.startsWith('_'))
    .map((f) => f.slice(0, -3))
    .sort();
}

function isDefinition(value: unknown): value is LandmarkDefinition {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.build === 'function' && Array.isArray(v.collision);
}

export async function loadDefinition(id: string): Promise<LandmarkDefinition> {
  const mod = (await import(pathToFileURL(join(MODELS_DIR, `${id}.ts`)).href)) as { default?: unknown };
  if (!isDefinition(mod.default)) throw new Error(`models/${id}.ts must export default a LandmarkDefinition`);
  return mod.default;
}

export async function loadDefinitions(): Promise<LandmarkDefinition[]> {
  const out: LandmarkDefinition[] = [];
  for (const id of definitionIds()) out.push(await loadDefinition(id));
  return out;
}

/** Ground distance between two geodetic points (spherical, good to well under 1% here), metres. */
export function groundDistanceM(latA: number, lonA: number, latB: number, lonB: number): number {
  const R = 6_371_008.8;
  const rad = Math.PI / 180;
  const dLat = (latB - latA) * rad;
  const dLon = (lonB - lonA) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(latA * rad) * Math.cos(latB * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function finitePoints(points: readonly ShapeVec2[]): boolean {
  return points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
}

/** Problems with a definition that need no geometry (the file name is `fileId`). */
export function definitionProblems(def: LandmarkDefinition, fileId: string): string[] {
  const problems: string[] = [];
  if (def.id !== fileId) problems.push(`id '${def.id}' differs from the file name '${fileId}'`);
  const listed = LANDMARKS_BY_ID.get(def.id);
  if (!listed) {
    problems.push(`'${def.id}' is not in src/data/landmarks.ts`);
  } else {
    if (listed.kind === 'natural') problems.push(`'${def.id}' is a natural landmark: it is the terrain, not a model`);
    const offset = groundDistanceM(listed.latDeg, listed.lonDeg, def.anchor.latDeg, def.anchor.lonDeg);
    if (offset > MAX_ANCHOR_OFFSET_M) problems.push(`anchor is ${offset.toFixed(0)} m from the list coordinate`);
  }
  if (!(def.headingDeg >= 0 && def.headingDeg < 360)) problems.push('headingDeg must be in [0, 360)');
  if (def.anchorNote.trim() === '' || def.headingNote.trim() === '') problems.push('anchorNote and headingNote are required');
  def.collision.forEach((shape, i) => {
    for (const p of shapeProblems(shape)) problems.push(`collision[${i}]: ${p}`);
  });
  if (def.collision.length === 0) problems.push('no collision shapes');
  const partNodes = new Set(def.placement.parts.map((p) => p.node));
  def.collision.forEach((shape, i) => {
    if (shape.part !== undefined && !partNodes.has(shape.part)) {
      problems.push(`collision[${i}].part '${shape.part}' is not a placement part`);
    }
  });
  for (const g of [def.placement, ...def.placement.parts]) {
    if (g.samples.length === 0 || !finitePoints(g.samples)) problems.push('every ground sampling needs finite samples');
  }
  if (partNodes.size !== def.placement.parts.length) problems.push('placement parts must name distinct nodes');
  def.exclusion.forEach((e, i) => {
    if (e.kind === 'circle' && !(e.radiusM > 0 && finitePoints([e.centre]))) problems.push(`exclusion[${i}]: bad circle`);
    if (e.kind === 'polygon' && !(e.points.length >= 3 && finitePoints(e.points))) problems.push(`exclusion[${i}]: bad polygon`);
  });
  (def.terrain ?? []).forEach((zone, i) => {
    const e = zone.shape;
    if (e.kind === 'circle' && !(e.radiusM > 0 && finitePoints([e.centre]))) problems.push(`terrain[${i}]: bad circle`);
    if (e.kind === 'polygon' && !(e.points.length >= 3 && finitePoints(e.points))) problems.push(`terrain[${i}]: bad polygon`);
    if (zone.mode !== 'flatten' && zone.mode !== 'raise') problems.push(`terrain[${i}]: mode must be 'flatten' or 'raise'`);
    if (!Number.isFinite(zone.heightMslM)) problems.push(`terrain[${i}]: heightMslM must be finite`);
    if (!(zone.blendM >= 0 && Number.isFinite(zone.blendM))) problems.push(`terrain[${i}]: blendM must be finite and >= 0`);
  });
  const urls = new Set(def.sources.map((s) => s.url));
  if (urls.size === 0) problems.push('no sources');
  for (const d of def.dimensions) {
    if (!urls.has(d.source)) problems.push(`dimension '${d.what}': source ${d.source} is not in sources`);
  }
  return problems;
}

/** Problems with a built model (budgets, parts present). */
export function builtProblems(def: LandmarkDefinition, summary: GlbSummary, bytes: number): string[] {
  const problems: string[] = [];
  if (summary.triangles > LANDMARK_BUDGET.triangles) problems.push(`${summary.triangles} triangles > ${LANDMARK_BUDGET.triangles}`);
  if (bytes > LANDMARK_BUDGET.bytes) problems.push(`${bytes} bytes > ${LANDMARK_BUDGET.bytes}`);
  if (summary.nodes > LANDMARK_BUDGET.nodes) problems.push(`${summary.nodes} nodes > ${LANDMARK_BUDGET.nodes}`);
  const top = new Set(summary.topLevel);
  for (const part of def.placement.parts) {
    if (!top.has(part.node)) problems.push(`placement part '${part.node}' is not a top-level node of the model`);
  }
  return problems;
}

/** Radius about the origin that holds every vertex and every collision shape, metres. */
export function enclosingRadius(def: LandmarkDefinition, summary: GlbSummary): number {
  return Math.max(summary.boundingRadius, new ShapeSet(def.collision).radius);
}

/** The manifest entry of a built definition. */
export function manifestEntry(def: LandmarkDefinition, summary: GlbSummary, bytes: number): LandmarkModelEntry {
  return {
    id: def.id,
    url: glbUrl(def.id),
    anchor: { latDeg: def.anchor.latDeg, lonDeg: def.anchor.lonDeg },
    headingDeg: def.headingDeg,
    placement: def.placement,
    boundingRadiusM: Math.ceil(enclosingRadius(def, summary) * 10) / 10,
    boundsMin: summary.bounds.min,
    boundsMax: summary.bounds.max,
    collision: def.collision,
    exclusion: def.exclusion,
    // Optional: left out of the manifest when the definition has none.
    terrain: def.terrain,
    triangles: summary.triangles,
    bytes,
    nodes: summary.nodes,
  };
}
