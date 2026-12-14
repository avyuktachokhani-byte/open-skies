/**
 * Distances, bearings and destination points on the sphere (great circle) and on the WGS84
 * ellipsoid (geodesic).
 *
 * The ellipsoidal solutions are Vincenty's (1975) direct and inverse formulae, accurate to
 * about half a millimetre. Vincenty's inverse iteration does not converge for nearly antipodal
 * points; those are solved by a search over the departure azimuth on the auxiliary sphere
 * (the approach of Karney 2013, with Vincenty's series), so every pair of points has a solution.
 *
 * Angles in this file's public API are DEGREES (it serves the map / teleport UI); bearings are
 * true bearings clockwise from north in [0, 360).
 */

import {
  DEG_TO_RAD,
  EARTH_MEAN_RADIUS_M,
  RAD_TO_DEG,
  WGS84_A,
  WGS84_B,
  WGS84_F,
  wrap360,
  wrapLonDeg,
  wrapPi,
} from './wgs84';

export interface GeodesicInverse {
  /** Length of the shortest geodesic, metres. */
  distanceM: number;
  /** Bearing of the geodesic at the first point, degrees [0, 360). */
  initialBearingDeg: number;
  /** Bearing of the geodesic on arrival at the second point, degrees [0, 360). */
  finalBearingDeg: number;
}

export interface GeodesicDirect {
  latDeg: number;
  lonDeg: number;
  /** Bearing of the geodesic on arrival, degrees [0, 360). */
  finalBearingDeg: number;
}

export interface LatLonDeg {
  latDeg: number;
  lonDeg: number;
}

const EP2 = (WGS84_A * WGS84_A - WGS84_B * WGS84_B) / (WGS84_B * WGS84_B);
const TWO_PI = 2 * Math.PI;

function seriesA(u2: number): number {
  return 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
}

function seriesB(u2: number): number {
  return (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
}

function deltaSigma(b: number, sinSigma: number, cosSigma: number, cos2SigmaM: number): number {
  const c2 = cos2SigmaM * cos2SigmaM;
  return (
    b *
    sinSigma *
    (cos2SigmaM +
      (b / 4) * (cosSigma * (-1 + 2 * c2) - (b / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * c2)))
  );
}

function longitudeCorrection(
  cos2Alpha: number,
  sinAlpha: number,
  sigma: number,
  sinSigma: number,
  cosSigma: number,
  cos2SigmaM: number,
): number {
  const c = (WGS84_F / 16) * cos2Alpha * (4 + WGS84_F * (4 - 3 * cos2Alpha));
  return (
    (1 - c) *
    WGS84_F *
    sinAlpha *
    (sigma + c * sinSigma * (cos2SigmaM + c * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)))
  );
}

function mod2Pi(x: number): number {
  const m = x % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

interface AzimuthTrial {
  valid: boolean;
  /** Longitude difference reached minus the one wanted, radians. */
  miss: number;
  distanceM: number;
  finalBearing: number;
}

/**
 * Follow the geodesic that leaves reduced latitude u1 on azimuth alpha1 until it reaches reduced
 * latitude u2 near the far side of the ellipsoid, and report the longitude difference covered.
 */
function azimuthTrial(sinU1: number, cosU1: number, sinU2: number, alpha1: number, lon12: number, out: AzimuthTrial): void {
  const sinAlpha1 = Math.sin(alpha1);
  const cosAlpha1 = Math.cos(alpha1);
  const sinAlpha0 = sinAlpha1 * cosU1;
  const cos2Alpha0 = 1 - sinAlpha0 * sinAlpha0;
  const cosAlpha0 = Math.sqrt(cos2Alpha0);
  const ratio = cosAlpha0 > 0 ? sinU2 / cosAlpha0 : 2;
  if (ratio > 1 || ratio < -1) {
    out.valid = false;
    return;
  }
  const sigma1 = Math.atan2(sinU1, cosAlpha1 * cosU1);
  const sigma2a = Math.asin(ratio);
  const sigma2b = Math.PI - sigma2a;
  const sigma12a = mod2Pi(sigma2a - sigma1);
  const sigma12b = mod2Pi(sigma2b - sigma1);
  const useA = Math.abs(sigma12a - Math.PI) < Math.abs(sigma12b - Math.PI);
  const sigma2 = useA ? sigma2a : sigma2b;
  const sigma12 = useA ? sigma12a : sigma12b;
  const omega1 = Math.atan2(sinAlpha0 * Math.sin(sigma1), Math.cos(sigma1));
  const omega2 = Math.atan2(sinAlpha0 * Math.sin(sigma2), Math.cos(sigma2));
  const omega12 = mod2Pi(omega2 - omega1);
  const sinSigma = Math.sin(sigma12);
  const cosSigma = Math.cos(sigma12);
  const cos2SigmaM = Math.cos(sigma1 + sigma2);
  const lambda12 = omega12 - longitudeCorrection(cos2Alpha0, sinAlpha0, sigma12, sinSigma, cosSigma, cos2SigmaM);
  const u2 = cos2Alpha0 * EP2;
  out.valid = true;
  out.miss = lambda12 - lon12;
  out.distanceM = WGS84_B * seriesA(u2) * (sigma12 - deltaSigma(seriesB(u2), sinSigma, cosSigma, cos2SigmaM));
  out.finalBearing = Math.atan2(sinAlpha0, cosAlpha0 * Math.cos(sigma2));
}

/** Nearly antipodal inverse problem: search the departure azimuth. lon12 is in [0, pi]. */
function antipodalInverse(sinU1: number, cosU1: number, sinU2: number, lon12: number): [number, number, number] {
  const samples = 720;
  const trial: AzimuthTrial = { valid: false, miss: 0, distanceM: 0, finalBearing: 0 };
  // Shortest geodesic among the azimuths that hit the target longitude exactly.
  let bestDistance = Infinity;
  let bestAlpha = 0;
  let bestFinal = 0;
  // Closest approach, used only if no azimuth hits it (cannot happen for valid input).
  let nearMiss = Infinity;
  let nearDistance = 0;
  let nearAlpha = 0;
  let nearFinal = 0;
  let prevAlpha = 0;
  let prevMiss = 0;
  let prevValid = false;
  for (let i = 0; i <= samples; i++) {
    const alpha = (Math.PI * i) / samples;
    azimuthTrial(sinU1, cosU1, sinU2, alpha, lon12, trial);
    const valid = trial.valid;
    const miss = trial.miss;
    if (valid) {
      if (Math.abs(miss) < Math.abs(nearMiss)) {
        nearMiss = miss;
        nearDistance = trial.distanceM;
        nearAlpha = alpha;
        nearFinal = trial.finalBearing;
      }
      let root = Math.abs(miss) < 1e-13 ? alpha : NaN;
      if (Number.isNaN(root) && prevValid && prevMiss * miss < 0) {
        let lo = prevAlpha;
        let hi = alpha;
        let missLo = prevMiss;
        for (let k = 0; k < 80; k++) {
          const mid = 0.5 * (lo + hi);
          azimuthTrial(sinU1, cosU1, sinU2, mid, lon12, trial);
          if (!trial.valid) break;
          if (missLo * trial.miss <= 0) {
            hi = mid;
          } else {
            lo = mid;
            missLo = trial.miss;
          }
        }
        root = 0.5 * (lo + hi);
      }
      if (!Number.isNaN(root)) {
        azimuthTrial(sinU1, cosU1, sinU2, root, lon12, trial);
        // A sign change across a branch jump is not a root: require the miss to vanish.
        if (trial.valid && Math.abs(trial.miss) < 1e-9 && trial.distanceM < bestDistance) {
          bestDistance = trial.distanceM;
          bestAlpha = root;
          bestFinal = trial.finalBearing;
        }
      }
    }
    prevValid = valid;
    prevMiss = miss;
    prevAlpha = alpha;
  }
  if (bestDistance === Infinity) return [nearDistance, nearAlpha, nearFinal];
  return [bestDistance, bestAlpha, bestFinal];
}

/** Shortest path between two points on the WGS84 ellipsoid. */
export function geodesicInverse(lat1Deg: number, lon1Deg: number, lat2Deg: number, lon2Deg: number): GeodesicInverse {
  const lonDiff = wrapPi((lon2Deg - lon1Deg) * DEG_TO_RAD);
  const eastward = lonDiff >= 0;
  const lon12 = Math.abs(lonDiff);
  const u1 = Math.atan((1 - WGS84_F) * Math.tan(lat1Deg * DEG_TO_RAD));
  const u2 = Math.atan((1 - WGS84_F) * Math.tan(lat2Deg * DEG_TO_RAD));
  const sinU1 = Math.sin(u1);
  const cosU1 = Math.cos(u1);
  const sinU2 = Math.sin(u2);
  const cosU2 = Math.cos(u2);

  let lambda = lon12;
  let sinSigma = 0;
  let cosSigma = 1;
  let sigma = 0;
  let sinAlpha = 0;
  let cos2Alpha = 1;
  let cos2SigmaM = 0;
  let sinLambda = 0;
  let cosLambda = 1;
  let converged = false;
  for (let i = 0; i < 100; i++) {
    sinLambda = Math.sin(lambda);
    cosLambda = Math.cos(lambda);
    const t1 = cosU2 * sinLambda;
    const t2 = cosU1 * sinU2 - sinU1 * cosU2 * cosLambda;
    sinSigma = Math.sqrt(t1 * t1 + t2 * t2);
    if (sinSigma === 0) {
      // Coincident points (exactly antipodal points are handled by the azimuth search below).
      if (lon12 < 1 && Math.abs(u1 - u2) < 1) return { distanceM: 0, initialBearingDeg: 0, finalBearingDeg: 0 };
      break;
    }
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cos2Alpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cos2Alpha > 1e-15 ? cosSigma - (2 * sinU1 * sinU2) / cos2Alpha : 0;
    const next = lon12 + longitudeCorrection(cos2Alpha, sinAlpha, sigma, sinSigma, cosSigma, cos2SigmaM);
    const change = Math.abs(next - lambda);
    lambda = next;
    if (lambda > Math.PI) break;
    if (change < 1e-13) {
      converged = true;
      break;
    }
  }

  let distanceM: number;
  let alpha1: number;
  let alpha2: number;
  if (converged) {
    const uSq = cos2Alpha * EP2;
    distanceM = WGS84_B * seriesA(uSq) * (sigma - deltaSigma(seriesB(uSq), sinSigma, cosSigma, cos2SigmaM));
    sinLambda = Math.sin(lambda);
    cosLambda = Math.cos(lambda);
    alpha1 = Math.atan2(cosU2 * sinLambda, cosU1 * sinU2 - sinU1 * cosU2 * cosLambda);
    alpha2 = Math.atan2(cosU1 * sinLambda, -sinU1 * cosU2 + cosU1 * sinU2 * cosLambda);
  } else {
    [distanceM, alpha1, alpha2] = antipodalInverse(sinU1, cosU1, sinU2, lon12);
  }
  if (!eastward) {
    alpha1 = -alpha1;
    alpha2 = -alpha2;
  }
  return {
    distanceM,
    initialBearingDeg: wrap360(alpha1 * RAD_TO_DEG),
    finalBearingDeg: wrap360(alpha2 * RAD_TO_DEG),
  };
}

/** Length in metres of the shortest path between two points on the WGS84 ellipsoid. */
export function geodesicDistance(lat1Deg: number, lon1Deg: number, lat2Deg: number, lon2Deg: number): number {
  return geodesicInverse(lat1Deg, lon1Deg, lat2Deg, lon2Deg).distanceM;
}

/** Point reached by travelling `distanceM` along the geodesic that leaves on `bearingDeg`. */
export function geodesicDirect(latDeg: number, lonDeg: number, bearingDeg: number, distanceM: number): GeodesicDirect {
  const alpha1 = bearingDeg * DEG_TO_RAD;
  const sinAlpha1 = Math.sin(alpha1);
  const cosAlpha1 = Math.cos(alpha1);
  const u1 = Math.atan((1 - WGS84_F) * Math.tan(latDeg * DEG_TO_RAD));
  const sinU1 = Math.sin(u1);
  const cosU1 = Math.cos(u1);
  const sigma1 = Math.atan2(sinU1, cosU1 * cosAlpha1);
  const sinAlpha = cosU1 * sinAlpha1;
  const cos2Alpha = 1 - sinAlpha * sinAlpha;
  const uSq = cos2Alpha * EP2;
  const a = seriesA(uSq);
  const b = seriesB(uSq);
  const first = distanceM / (WGS84_B * a);
  let sigma = first;
  let sinSigma = Math.sin(sigma);
  let cosSigma = Math.cos(sigma);
  let cos2SigmaM = Math.cos(2 * sigma1 + sigma);
  for (let i = 0; i < 100; i++) {
    const next = first + deltaSigma(b, sinSigma, cosSigma, cos2SigmaM);
    const change = Math.abs(next - sigma);
    sigma = next;
    sinSigma = Math.sin(sigma);
    cosSigma = Math.cos(sigma);
    cos2SigmaM = Math.cos(2 * sigma1 + sigma);
    if (change < 1e-13) break;
  }
  const tmp = sinU1 * sinSigma - cosU1 * cosSigma * cosAlpha1;
  const lat2 = Math.atan2(
    sinU1 * cosSigma + cosU1 * sinSigma * cosAlpha1,
    (1 - WGS84_F) * Math.sqrt(sinAlpha * sinAlpha + tmp * tmp),
  );
  const lambda = Math.atan2(sinSigma * sinAlpha1, cosU1 * cosSigma - sinU1 * sinSigma * cosAlpha1);
  const lon12 = lambda - longitudeCorrection(cos2Alpha, sinAlpha, sigma, sinSigma, cosSigma, cos2SigmaM);
  return {
    latDeg: lat2 * RAD_TO_DEG,
    lonDeg: wrapLonDeg(lonDeg + lon12 * RAD_TO_DEG),
    finalBearingDeg: wrap360(Math.atan2(sinAlpha, -tmp) * RAD_TO_DEG),
  };
}

/** Great-circle (haversine) distance in metres on a sphere of radius `radiusM`. */
export function greatCircleDistance(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number,
  radiusM: number = EARTH_MEAN_RADIUS_M,
): number {
  const lat1 = lat1Deg * DEG_TO_RAD;
  const lat2 = lat2Deg * DEG_TO_RAD;
  const sLat = Math.sin((lat2 - lat1) / 2);
  const sLon = Math.sin(((lon2Deg - lon1Deg) * DEG_TO_RAD) / 2);
  const h = sLat * sLat + Math.cos(lat1) * Math.cos(lat2) * sLon * sLon;
  return 2 * radiusM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial true bearing of the great circle from point 1 to point 2, degrees [0, 360). */
export function greatCircleInitialBearingDeg(lat1Deg: number, lon1Deg: number, lat2Deg: number, lon2Deg: number): number {
  const lat1 = lat1Deg * DEG_TO_RAD;
  const lat2 = lat2Deg * DEG_TO_RAD;
  const dLon = (lon2Deg - lon1Deg) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return wrap360(Math.atan2(y, x) * RAD_TO_DEG);
}

/** Point reached by travelling `distanceM` along the great circle that leaves on `bearingDeg`. */
export function greatCircleDestination(
  latDeg: number,
  lonDeg: number,
  bearingDeg: number,
  distanceM: number,
  radiusM: number = EARTH_MEAN_RADIUS_M,
): LatLonDeg {
  const lat1 = latDeg * DEG_TO_RAD;
  const bearing = bearingDeg * DEG_TO_RAD;
  const d = distanceM / radiusM;
  const sinLat2 = Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearing);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const dLon = Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * sinLat2);
  return { latDeg: lat2 * RAD_TO_DEG, lonDeg: wrapLonDeg(lonDeg + dLon * RAD_TO_DEG) };
}
