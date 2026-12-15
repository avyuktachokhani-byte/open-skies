/**
 * Converts an Earth-fixed (ECEF) direction, such as the sun direction Cesium lights the scene
 * with, into azimuth and elevation at a place. Pure.
 */

const DEG = Math.PI / 180;

export interface DirectionLike {
  x: number;
  y: number;
  z: number;
}

/**
 * Azimuth (degrees clockwise from true north, 0..360) and elevation (degrees above the
 * geodetic horizon) of an ECEF direction seen from `latDeg`, `lonDeg`. The direction need not
 * be normalised; for a distant body such as the sun the observer's position does not matter.
 */
export function sunAzimuthElevation(
  direction: DirectionLike,
  latDeg: number,
  lonDeg: number,
): { azimuthDeg: number; elevationDeg: number } {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);
  const { x, y, z } = direction;
  const east = -sinLon * x + cosLon * y;
  const north = -sinLat * cosLon * x - sinLat * sinLon * y + cosLat * z;
  const up = cosLat * cosLon * x + cosLat * sinLon * y + sinLat * z;
  const horizontal = Math.hypot(east, north);
  const azimuth = Math.atan2(east, north) / DEG;
  return {
    azimuthDeg: azimuth < 0 ? azimuth + 360 : azimuth,
    elevationDeg: Math.atan2(up, horizontal) / DEG,
  };
}
