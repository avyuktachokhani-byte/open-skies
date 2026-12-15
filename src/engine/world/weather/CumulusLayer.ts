/**
 * Fair-weather cumulus drawn with Cesium's CloudCollection (procedural, noise-shaded cloud
 * billboards). The clouds around the player come from the deterministic field in
 * cumulusField.ts; this class keeps a CumulusCloud for each one in range, adds and removes
 * them as the player moves, and keeps their height and brightness current.
 */
import { Cartesian2, Cartesian3, CloudCollection, type CumulusCloud, type PrimitiveCollection } from 'cesium';
import { cumulusAround, insideCumulus, type CumulusSpec } from './cumulusField';
import type { CloudLayerSpec } from './presets';

/** The player has to move this far before the set of clouds is recomputed, metres. */
const REFRESH_DISTANCE_M = 400;
/** Vertical size of a cloud in the cloud shader's shape space. */
const SHAPE_HEIGHT = 12;

interface LiveCloud {
  spec: CumulusSpec;
  cloud: CumulusCloud;
}

export interface CumulusBudget {
  radiusM: number;
  maxClouds: number;
}

export class CumulusLayer {
  private readonly collection: CloudCollection;
  private readonly live = new Map<string, LiveCloud>();
  private lastLat = Number.NaN;
  private lastLon = Number.NaN;
  private baseM = 0;
  private brightness = -1;
  private budget: CumulusBudget;

  constructor(
    private readonly primitives: PrimitiveCollection,
    private readonly layer: CloudLayerSpec,
    budget: CumulusBudget,
  ) {
    this.budget = budget;
    this.collection = new CloudCollection({ noiseDetail: 16 });
    primitives.add(this.collection);
  }

  get count(): number {
    return this.live.size;
  }

  /** Ellipsoidal height of the layer's nominal base, metres. */
  get base(): number {
    return this.baseM;
  }

  setBudget(budget: CumulusBudget): void {
    if (budget.radiusM !== this.budget.radiusM || budget.maxClouds !== this.budget.maxClouds) {
      this.budget = budget;
      this.lastLat = Number.NaN;
    }
  }

  /**
   * @param baseM ellipsoidal height of the layer's base (regional ground + the preset's base).
   * @param brightness 0..1 (daylight and sun through the haze).
   */
  update(latDeg: number, lonDeg: number, baseM: number, brightness: number): void {
    const heightChanged = Math.abs(baseM - this.baseM) > 5;
    this.baseM = baseM;
    const moved =
      Number.isNaN(this.lastLat) ||
      Math.hypot((latDeg - this.lastLat) * 111_195, (lonDeg - this.lastLon) * 111_195 * Math.cos((latDeg * Math.PI) / 180)) >
        REFRESH_DISTANCE_M;
    if (moved) {
      this.lastLat = latDeg;
      this.lastLon = lonDeg;
      this.refresh(latDeg, lonDeg);
    } else if (heightChanged) {
      for (const entry of this.live.values()) {
        entry.cloud.position = this.positionOf(entry.spec);
      }
    }
    if (Math.abs(brightness - this.brightness) > 0.01) {
      this.brightness = brightness;
      for (const entry of this.live.values()) {
        entry.cloud.brightness = this.cloudBrightness(entry.spec);
      }
    }
  }

  /** 0..1: how deep inside a cloud the point is (the largest over all clouds). */
  insideAt(latDeg: number, lonDeg: number, heightM: number): number {
    const minBase = this.baseM - 100;
    if (heightM < minBase || heightM > this.baseM + this.layer.topAglM - this.layer.baseAglM + 200) {
      return 0;
    }
    let deepest = 0;
    for (const { spec } of this.live.values()) {
      deepest = Math.max(deepest, insideCumulus(spec, latDeg, lonDeg, heightM - (this.baseM + spec.baseOffsetM)));
    }
    return deepest;
  }

  dispose(): void {
    this.live.clear();
    if (!this.collection.isDestroyed()) {
      // remove() destroys the collection (PrimitiveCollection.destroyPrimitives is on by default).
      this.primitives.remove(this.collection);
    }
  }

  private refresh(latDeg: number, lonDeg: number): void {
    const depthMax = Math.max(this.layer.topAglM - this.layer.baseAglM, 200);
    const wanted = cumulusAround(
      latDeg,
      lonDeg,
      this.budget.radiusM,
      this.layer.coverage,
      [depthMax * 0.45, depthMax],
      this.budget.maxClouds,
    );
    const keep = new Set<string>();
    for (const spec of wanted) {
      keep.add(spec.key);
      if (!this.live.has(spec.key)) {
        const height = spec.depthM * 1.15;
        const cloud = this.collection.add({
          position: this.positionOf(spec),
          scale: new Cartesian2(spec.widthM, height),
          // maximumSize is in the shader's own shape space (sizes like Cesium's examples, about
          // 10-30 units), not metres: it sets the ellipsoid's proportions inside the billboard.
          maximumSize: new Cartesian3((SHAPE_HEIGHT * spec.widthM) / height, SHAPE_HEIGHT, 9 + 6 * spec.shape),
          slice: 0.3 + 0.2 * spec.shape,
          brightness: this.cloudBrightness(spec),
        });
        this.live.set(spec.key, { spec, cloud });
      }
    }
    for (const [key, entry] of this.live) {
      if (!keep.has(key)) {
        this.collection.remove(entry.cloud);
        this.live.delete(key);
      }
    }
  }

  private positionOf(spec: CumulusSpec): Cartesian3 {
    return Cartesian3.fromDegrees(spec.lonDeg, spec.latDeg, this.baseM + spec.baseOffsetM + spec.depthM / 2);
  }

  private cloudBrightness(spec: CumulusSpec): number {
    return Math.max(0.05, this.brightness * (0.9 + 0.1 * spec.shape));
  }
}
