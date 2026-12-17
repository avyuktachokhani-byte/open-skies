/**
 * The 'landmarks' collision source: the declared collision shapes of every placed landmark
 * model, transformed to where the model stands. Pure (no Cesium): the layer adds a landmark
 * once its ground height is known and removes it when it unloads.
 */
import { geodeticToEcef } from '@/lib/geo/ecef';
import type { Vec3 } from '@/lib/geo/wgs84';
import type { CollisionSource, RaycastHit } from '../collision';
import { distanceFromAnchor, ecefDirectionToModel, ecefToModel, type AnchorFrame } from './placement';
import { ShapeSet, shiftShape, type CollisionShape } from './shapes';

export const LANDMARK_SOURCE_NAME = 'landmarks';

export interface PlacedLandmark {
  id: string;
  frame: AnchorFrame;
  shapes: ShapeSet;
}

/**
 * The shapes of a model with each part's vertical offset applied (see LandmarkPart).
 * @param partOffsets metres to move the shapes of each part (by part = top-level node name).
 */
export function placedShapeSet(shapes: readonly CollisionShape[], partOffsets: ReadonlyMap<string, number>): ShapeSet {
  return new ShapeSet(shapes.map((shape) => (shape.part === undefined ? shape : shiftShape(shape, partOffsets.get(shape.part) ?? 0))));
}

const scratchEcef: Vec3 = [0, 0, 0];
const scratchModel: Vec3 = [0, 0, 0];
const scratchDirection: Vec3 = [0, 0, 0];

export class LandmarkCollisionSource implements CollisionSource {
  readonly name = LANDMARK_SOURCE_NAME;
  private readonly placed = new Map<string, PlacedLandmark>();

  /**
   * @param load called by `ensureLoaded`: places every landmark within the radius of the point
   *        that is not placed yet; resolves true when all of them are.
   */
  constructor(private readonly load: (latRad: number, lonRad: number, radiusM: number) => Promise<boolean> = () => Promise.resolve(true)) {}

  /** Adds or replaces a landmark's collision. */
  set(landmark: PlacedLandmark): void {
    this.placed.set(landmark.id, landmark);
  }

  remove(id: string): void {
    this.placed.delete(id);
  }

  get ids(): string[] {
    return [...this.placed.keys()];
  }

  get(id: string): PlacedLandmark | undefined {
    return this.placed.get(id);
  }

  heightAt(latRad: number, lonRad: number, maxHeightM: number = Number.POSITIVE_INFINITY): number | undefined {
    let best: number | undefined;
    for (const landmark of this.placed.values()) {
      const { frame, shapes } = landmark;
      if (distanceFromAnchor(frame, latRad, lonRad) > shapes.radius) {
        continue;
      }
      // The point at the anchor's height, in the model frame. Its y is the drop of the
      // ellipsoid below the model's tangent plane (a few centimetres).
      geodeticToEcef(latRad, lonRad, frame.heightM, scratchEcef);
      ecefToModel(frame, scratchEcef, scratchModel);
      const maxY = maxHeightM - frame.heightM + scratchModel[1];
      const top = shapes.heightAt(scratchModel[0], scratchModel[2], maxY);
      if (top === undefined) {
        continue;
      }
      const height = frame.heightM + top - scratchModel[1];
      if (height <= maxHeightM && (best === undefined || height > best)) {
        best = height;
      }
    }
    return best;
  }

  mayHitSphere(centreEcef: Vec3, radiusM: number): boolean {
    for (const landmark of this.placed.values()) {
      const { frame, shapes } = landmark;
      if (Math.hypot(centreEcef[0] - frame.origin[0], centreEcef[1] - frame.origin[1], centreEcef[2] - frame.origin[2]) - shapes.radius <= radiusM) {
        return true;
      }
    }
    return false;
  }

  raycast(originEcef: Vec3, dirEcef: Vec3, maxDistM: number): RaycastHit | null {
    let best: RaycastHit | null = null;
    for (const landmark of this.placed.values()) {
      const { frame, shapes } = landmark;
      const dx = originEcef[0] - frame.origin[0];
      const dy = originEcef[1] - frame.origin[1];
      const dz = originEcef[2] - frame.origin[2];
      const limit = best === null ? maxDistM : best.distance;
      if (Math.hypot(dx, dy, dz) - shapes.radius > limit) {
        continue;
      }
      ecefToModel(frame, originEcef, scratchModel);
      ecefDirectionToModel(frame, dirEcef, scratchDirection);
      const hit = shapes.raycast(scratchModel, scratchDirection, limit);
      if (hit !== null && (best === null || hit.distance < best.distance)) {
        best = {
          distance: hit.distance,
          position: [
            originEcef[0] + dirEcef[0] * hit.distance,
            originEcef[1] + dirEcef[1] * hit.distance,
            originEcef[2] + dirEcef[2] * hit.distance,
          ],
          source: this.name,
        };
      }
    }
    return best;
  }

  ensureLoaded(latRad: number, lonRad: number, radiusM: number): Promise<boolean> {
    return this.load(latRad, lonRad, radiusM);
  }
}
