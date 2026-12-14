import { describe, expect, it } from 'vitest';
import {
  UNIT_SYSTEMS,
  altitudeFromUnits,
  altitudeInUnits,
  degToRad,
  distanceInUnits,
  feetToMetres,
  formatAltitude,
  formatDistance,
  formatHeading,
  formatMach,
  formatMass,
  formatNumber,
  formatSpeed,
  formatVerticalSpeed,
  fpmToMs,
  kgToPounds,
  kmhToKnots,
  kmhToMph,
  kmhToMs,
  knotsToKmh,
  knotsToMph,
  knotsToMs,
  massInUnits,
  metresToFeet,
  metresToNauticalMiles,
  metresToStatuteMiles,
  mphToKmh,
  mphToKnots,
  mphToMs,
  msToFpm,
  msToKmh,
  msToKnots,
  msToMph,
  nauticalMilesToMetres,
  poundsToKg,
  radToDeg,
  speedFromUnits,
  speedInUnits,
  statuteMilesToMetres,
  unitLabels,
  verticalSpeedInUnits,
} from '@/lib/units';

describe('unit conversions', () => {
  it('uses the exact international definitions', () => {
    expect(knotsToMs(1)).toBeCloseTo(0.514444444, 9);
    expect(knotsToKmh(1)).toBeCloseTo(1.852, 12);
    expect(knotsToMph(1)).toBeCloseTo(1.150779448, 9);
    expect(mphToKmh(1)).toBeCloseTo(1.609344, 12);
    expect(mphToMs(1)).toBeCloseTo(0.44704, 12);
    expect(kmhToMs(3.6)).toBeCloseTo(1, 12);
    expect(feetToMetres(1)).toBe(0.3048);
    expect(metresToFeet(1000)).toBeCloseTo(3280.839895, 6);
    expect(fpmToMs(1)).toBeCloseTo(0.00508, 12);
    expect(msToFpm(1)).toBeCloseTo(196.850394, 6);
    expect(poundsToKg(1)).toBe(0.45359237);
    expect(kgToPounds(1)).toBeCloseTo(2.204622622, 9);
    expect(nauticalMilesToMetres(1)).toBe(1852);
    expect(statuteMilesToMetres(1)).toBe(1609.344);
    expect(degToRad(180)).toBe(Math.PI);
    expect(radToDeg(Math.PI / 2)).toBe(90);
  });

  it('matches published aircraft figures', () => {
    // Cessna 172S: 2550 lb = 1157 kg, 124 kt = 230 km/h, 730 fpm = 3.71 m/s, 14,000 ft = 4267 m.
    expect(poundsToKg(2550)).toBeCloseTo(1156.66, 2);
    expect(knotsToKmh(124)).toBeCloseTo(229.648, 3);
    expect(fpmToMs(730)).toBeCloseTo(3.7084, 4);
    expect(feetToMetres(14000)).toBeCloseTo(4267.2, 6);
  });

  it('round-trips every pair', () => {
    const v = 123.456;
    expect(knotsToMs(msToKnots(v))).toBeCloseTo(v, 10);
    expect(kmhToMs(msToKmh(v))).toBeCloseTo(v, 10);
    expect(mphToMs(msToMph(v))).toBeCloseTo(v, 10);
    expect(kmhToKnots(knotsToKmh(v))).toBeCloseTo(v, 10);
    expect(mphToKnots(knotsToMph(v))).toBeCloseTo(v, 10);
    expect(mphToKmh(kmhToMph(v))).toBeCloseTo(v, 10);
    expect(feetToMetres(metresToFeet(v))).toBeCloseTo(v, 10);
    expect(fpmToMs(msToFpm(v))).toBeCloseTo(v, 10);
    expect(poundsToKg(kgToPounds(v))).toBeCloseTo(v, 10);
    expect(nauticalMilesToMetres(metresToNauticalMiles(v))).toBeCloseTo(v, 10);
    expect(statuteMilesToMetres(metresToStatuteMiles(v))).toBeCloseTo(v, 10);
    expect(degToRad(radToDeg(v))).toBeCloseTo(v, 10);
  });
});

describe('unit systems', () => {
  it('aviation = kt / ft / fpm, metric = km/h / m / m/s, imperial = mph / ft / fpm', () => {
    expect(UNIT_SYSTEMS).toEqual(['aviation', 'metric', 'imperial']);
    expect(unitLabels('aviation')).toMatchObject({ speed: 'kt', altitude: 'ft', verticalSpeed: 'fpm' });
    expect(unitLabels('metric')).toMatchObject({ speed: 'km/h', altitude: 'm', verticalSpeed: 'm/s' });
    expect(unitLabels('imperial')).toMatchObject({ speed: 'mph', altitude: 'ft', verticalSpeed: 'fpm' });
  });

  it('converts values into and out of each system', () => {
    const ms = knotsToMs(100);
    expect(speedInUnits(ms, 'aviation')).toBeCloseTo(100, 9);
    expect(speedInUnits(ms, 'metric')).toBeCloseTo(185.2, 9);
    expect(speedInUnits(ms, 'imperial')).toBeCloseTo(115.0779, 4);
    for (const system of UNIT_SYSTEMS) {
      expect(speedFromUnits(speedInUnits(ms, system), system)).toBeCloseTo(ms, 10);
      expect(altitudeFromUnits(altitudeInUnits(1234, system), system)).toBeCloseTo(1234, 10);
    }
    expect(altitudeInUnits(304.8, 'aviation')).toBeCloseTo(1000, 9);
    expect(altitudeInUnits(304.8, 'metric')).toBe(304.8);
    expect(altitudeInUnits(304.8, 'imperial')).toBeCloseTo(1000, 9);
    expect(verticalSpeedInUnits(5.08, 'aviation')).toBeCloseTo(1000, 9);
    expect(verticalSpeedInUnits(5.08, 'metric')).toBe(5.08);
    expect(distanceInUnits(1852, 'aviation')).toBeCloseTo(1, 12);
    expect(distanceInUnits(1852, 'metric')).toBeCloseTo(1.852, 12);
    expect(distanceInUnits(1609.344, 'imperial')).toBeCloseTo(1, 12);
    expect(massInUnits(100, 'aviation')).toBe(100);
    expect(massInUnits(100, 'imperial')).toBeCloseTo(220.462, 3);
  });
});

describe('formatters', () => {
  it('formats numbers with separators regardless of locale', () => {
    expect(formatNumber(1234567.891, 0)).toBe('1,234,568');
    expect(formatNumber(-1234.5, 1)).toBe('-1,234.5');
    expect(formatNumber(999, 0)).toBe('999');
    expect(formatNumber(-0.04, 1)).toBe('0.0');
    expect(formatNumber(NaN)).toBe('--');
  });

  it('formats speed', () => {
    const ms = knotsToMs(124);
    expect(formatSpeed(ms, 'aviation')).toBe('124 kt');
    expect(formatSpeed(ms, 'metric')).toBe('230 km/h');
    expect(formatSpeed(ms, 'imperial')).toBe('143 mph');
    expect(formatSpeed(ms, 'aviation', 1)).toBe('124.0 kt');
  });

  it('formats altitude', () => {
    const m = feetToMetres(38000);
    expect(formatAltitude(m, 'aviation')).toBe('38,000 ft');
    expect(formatAltitude(m, 'metric')).toBe('11,582 m');
    expect(formatAltitude(m, 'imperial')).toBe('38,000 ft');
    expect(formatAltitude(-12.4, 'metric')).toBe('-12 m');
  });

  it('formats vertical speed with a sign', () => {
    expect(formatVerticalSpeed(fpmToMs(734), 'aviation')).toBe('+730 fpm');
    expect(formatVerticalSpeed(fpmToMs(-1806), 'imperial')).toBe('-1,810 fpm');
    expect(formatVerticalSpeed(3.74, 'metric')).toBe('+3.7 m/s');
    expect(formatVerticalSpeed(-0.02, 'metric')).toBe('0.0 m/s');
    expect(formatVerticalSpeed(0, 'aviation')).toBe('0 fpm');
    expect(formatVerticalSpeed(fpmToMs(734), 'aviation', 100)).toBe('+700 fpm');
    expect(formatVerticalSpeed(NaN, 'aviation')).toBe('-- fpm');
  });

  it('formats distance, mass, heading and Mach', () => {
    expect(formatDistance(nauticalMilesToMetres(12.44), 'aviation')).toBe('12.4 nm');
    expect(formatDistance(23000, 'metric')).toBe('23.0 km');
    expect(formatDistance(statuteMilesToMetres(250.4), 'imperial')).toBe('250 mi');
    expect(formatMass(1157, 'aviation')).toBe('1,157 kg');
    expect(formatMass(1157, 'imperial')).toBe('2,551 lb');
    expect(formatHeading(7.4)).toBe('007');
    expect(formatHeading(359.6)).toBe('360');
    expect(formatHeading(0)).toBe('360');
    expect(formatHeading(-90)).toBe('270');
    expect(formatMach(0.7812)).toBe('M 0.78');
  });
});
