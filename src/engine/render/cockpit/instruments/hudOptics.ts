/**
 * Where each fighter's head-up display combiner sits in front of the pilot's design eye, and
 * the projection that makes its symbology CONFORMAL: a symbol drawn for a direction (azimuth,
 * elevation from the boresight, the body x axis) lands on the combiner exactly where that
 * direction crosses it, so the pitch ladder's horizon lies on the real horizon and the
 * flight-path marker on the point the aircraft is flying towards.
 *
 * The combiner is modelled as a flat vertical plate `distanceM` ahead of the eye (cockpit frame,
 * frames.ts), `widthM` x `heightM`, its centre `centreYM` above (negative: below) the eye line.
 * The layouts place the HUD face with exactly these numbers; the painter projects with them.
 *
 * Fields of view (instantaneous, from the design eye): F-16C wide-angle HUD 25 deg (cockpits.md),
 * F/A-18E 20 deg, Typhoon about 30 x 25 deg (BAE Systems), Su-27 ILS-31 about 20 deg.
 */
import type { AircraftId } from '@/sim/types';

export interface HudOptics {
  distanceM: number;
  widthM: number;
  heightM: number;
  centreYM: number;
}

/** All combiners share one aspect (1.2 : 1) so one painter design box fits every HUD face. */
export const HUD_ASPECT = 1.2;

function optics(distanceM: number, fovDeg: number, centreDownDeg: number): HudOptics {
  const heightM = 2 * distanceM * Math.tan((fovDeg * Math.PI) / 360);
  return { distanceM, widthM: heightM * HUD_ASPECT, heightM, centreYM: -distanceM * Math.tan((centreDownDeg * Math.PI) / 180) };
}

export const HUD_OPTICS: Readonly<Partial<Record<AircraftId, HudOptics>>> = {
  f16c: optics(0.56, 21, 5),
  fa18e: optics(0.6, 18, 5),
  typhoon: optics(0.58, 22, 4.5),
  su27: optics(0.6, 18, 5),
};

/** Canvas position (design-box pixels, W x H) of a direction given in degrees from the boresight. */
export function hudProject(o: HudOptics, w: number, h: number, azimuthDeg: number, elevationDeg: number): [number, number] {
  const x = o.distanceM * Math.tan((azimuthDeg * Math.PI) / 180);
  const y = o.distanceM * Math.tan((elevationDeg * Math.PI) / 180) - o.centreYM;
  return [w / 2 + (x / o.widthM) * w, h / 2 - (y / o.heightM) * h];
}

/** Design-box pixels per degree near the boresight. */
export function hudPxPerDeg(o: HudOptics, h: number): number {
  return (o.distanceM * Math.tan(Math.PI / 180) * h) / o.heightM;
}
