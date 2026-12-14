/**
 * What the landmarks layer is doing, for the UI and the tests: which landmark models are
 * loaded and on screen, and how far the nearest landmark of the list is. Pure apart from the
 * module-level store the running layer publishes to.
 *
 *   import { landmarkStatus } from '@/engine/world/landmarks/status';
 *   const stop = landmarkStatus.subscribe((snapshot) => render(snapshot.nearest));
 *   landmarkStatus.snapshot.landmarks.filter((l) => l.visible);
 *
 * The snapshot changes at most a few times per second (never every frame).
 */
import { LANDMARKS, type Landmark } from '@/data/landmarks';

const DEG = Math.PI / 180;
const EARTH_RADIUS_M = 6_371_008.8;

/**
 * placing: within range, waiting for the terrain under it; loading: placed (collidable), the
 * model is downloading; shown: on the globe; failed: the model could not be loaded (nothing
 * of it is drawn or collidable).
 */
export type LandmarkState = 'placing' | 'loading' | 'shown' | 'failed';

export interface LandmarkRuntimeStatus {
  id: string;
  /** Display name from the landmark list (the id for test-only models). */
  name: string;
  state: LandmarkState;
  /** Horizontal distance from the player to the model's anchor, metres. */
  distanceM: number;
  /** Ellipsoidal height of the ground the model was set on (main placement), metres; null while placing. */
  groundM: number | null;
  /** Shown and inside the camera's view. */
  visible: boolean;
}

export interface NearestLandmark {
  id: string;
  name: string;
  /** Great-circle distance from the player, metres. */
  distanceM: number;
}

export interface LandmarkSnapshot {
  /** Landmark models within loading range, nearest first. */
  readonly landmarks: readonly LandmarkRuntimeStatus[];
  /** The nearest of all landmarks in the list (natural ones included), or null before the first update. */
  readonly nearest: NearestLandmark | null;
}

/** Great-circle distance between two points in radians, metres (spherical Earth: well under 0.5% off). */
export function surfaceDistanceM(latA: number, lonA: number, latB: number, lonB: number): number {
  const h =
    Math.sin((latB - latA) / 2) ** 2 + Math.cos(latA) * Math.cos(latB) * Math.sin((lonB - lonA) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The nearest landmark of `list` to a point (radians), or null for an empty list. */
export function nearestLandmark(
  latRad: number,
  lonRad: number,
  list: readonly Landmark[] = LANDMARKS,
): NearestLandmark | null {
  let best: NearestLandmark | null = null;
  for (const landmark of list) {
    const distanceM = surfaceDistanceM(latRad, lonRad, landmark.latDeg * DEG, landmark.lonDeg * DEG);
    if (best === null || distanceM < best.distanceM) {
      best = { id: landmark.id, name: landmark.name, distanceM };
    }
  }
  return best;
}

export type LandmarkStatusListener = (snapshot: LandmarkSnapshot) => void;

const EMPTY: LandmarkSnapshot = { landmarks: [], nearest: null };

export class LandmarkStatusStore {
  private current: LandmarkSnapshot = EMPTY;
  private readonly listeners = new Set<LandmarkStatusListener>();

  get snapshot(): LandmarkSnapshot {
    return this.current;
  }

  /** @returns a function that unsubscribes. The listener is not called for the current snapshot. */
  subscribe(listener: LandmarkStatusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Called by the landmarks layer. */
  publish(snapshot: LandmarkSnapshot): void {
    this.current = snapshot;
    for (const listener of [...this.listeners]) {
      listener(snapshot);
    }
  }

  /** Called when the layer ends. */
  clear(): void {
    if (this.current !== EMPTY) {
      this.publish(EMPTY);
    }
  }
}

/** The one store the running landmarks layer publishes to. */
export const landmarkStatus = new LandmarkStatusStore();
