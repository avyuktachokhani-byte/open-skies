import { describe, expect, it } from 'vitest';
import { parseCoordinates } from '@/lib/geo';

function expectCoords(text: string, latDeg: number, lonDeg: number, digits = 9): void {
  const r = parseCoordinates(text);
  expect(r, `"${text}" should parse`).not.toBeNull();
  expect(r!.latDeg).toBeCloseTo(latDeg, digits);
  expect(r!.lonDeg).toBeCloseTo(lonDeg, digits);
}

describe('parseCoordinates', () => {
  it('parses decimal degrees with comma or whitespace', () => {
    expectCoords('48.8584, 2.2945', 48.8584, 2.2945);
    expectCoords('48.8584 2.2945', 48.8584, 2.2945);
    expectCoords('-22.9519,-43.2105', -22.9519, -43.2105);
    expectCoords('  -33.8568 ;  151.2153  ', -33.8568, 151.2153);
    expectCoords('+40.7128,-74.0060', 40.7128, -74.006);
    expectCoords('0, 0', 0, 0);
    expectCoords('27 86', 27, 86);
    expectCoords('.5 -.25', 0.5, -0.25);
    expectCoords('48.8584\t2.2945', 48.8584, 2.2945);
    expectCoords('−22.9519, −43.2105', -22.9519, -43.2105);
  });

  it('parses hemisphere letters before or after the numbers', () => {
    expectCoords('22.9519S 43.2105W', -22.9519, -43.2105);
    expectCoords('N48.8584 E2.2945', 48.8584, 2.2945);
    expectCoords('S 22.9519, W 43.2105', -22.9519, -43.2105);
    expectCoords('48.8584 N, 2.2945 E', 48.8584, 2.2945);
    expectCoords('33.8568s 151.2153e', -33.8568, 151.2153);
    expectCoords('48.8584°N 2.2945°E', 48.8584, 2.2945);
  });

  it('accepts longitude first when the letters say so', () => {
    expectCoords('E2.2945 N48.8584', 48.8584, 2.2945);
    expectCoords('43.2105W 22.9519S', -22.9519, -43.2105);
  });

  it('parses degrees, minutes and seconds', () => {
    expectCoords('48°51\'30.2"N 2°17\'40.2"E', 48 + 51 / 60 + 30.2 / 3600, 2 + 17 / 60 + 40.2 / 3600);
    expectCoords('22°57′7″S 43°12′38″W', -(22 + 57 / 60 + 7 / 3600), -(43 + 12 / 60 + 38 / 3600));
    expectCoords('48 51 30.2 N 2 17 40.2 E', 48 + 51 / 60 + 30.2 / 3600, 2 + 17 / 60 + 40.2 / 3600);
    expectCoords('N 48° 51\' 30.2", E 2° 17\' 40.2"', 48 + 51 / 60 + 30.2 / 3600, 2 + 17 / 60 + 40.2 / 3600);
    expectCoords("48°51'30.2''N 2°17'40.2''E", 48 + 51 / 60 + 30.2 / 3600, 2 + 17 / 60 + 40.2 / 3600);
    expectCoords('-22°57\'7" -43°12\'38"', -(22 + 57 / 60 + 7 / 3600), -(43 + 12 / 60 + 38 / 3600));
    expectCoords('0°30\'0"S 0°15\'0"W', -0.5, -0.25);
  });

  it('parses degrees and decimal minutes', () => {
    expectCoords("48°51.503'N 2°17.670'E", 48 + 51.503 / 60, 2 + 17.67 / 60);
    expectCoords('48 51.503 N, 2 17.670 E', 48 + 51.503 / 60, 2 + 17.67 / 60);
    expectCoords('48 51.503, 2 17.670', 48 + 51.503 / 60, 2 + 17.67 / 60);
  });

  it('accepts the limits of the valid range', () => {
    expectCoords('90, 180', 90, 180);
    expectCoords('-90, -180', -90, -180);
    expectCoords('90N 180W', 90, -180);
  });

  it('never returns negative zero', () => {
    const r = parseCoordinates('0S 0W');
    expect(Object.is(r!.latDeg, 0)).toBe(true);
    expect(Object.is(r!.lonDeg, 0)).toBe(true);
  });

  it('rejects out-of-range values', () => {
    expect(parseCoordinates('90.0001, 0')).toBeNull();
    expect(parseCoordinates('-91, 10')).toBeNull();
    expect(parseCoordinates('45, 180.5')).toBeNull();
    expect(parseCoordinates('45, -181')).toBeNull();
    expect(parseCoordinates('91N 10E')).toBeNull();
    expect(parseCoordinates('48°61\'0"N 2°0\'0"E')).toBeNull();
    expect(parseCoordinates('48°10\'60"N 2°0\'0"E')).toBeNull();
    expect(parseCoordinates('89°59\'59"N 180°0\'1"E')).toBeNull();
  });

  it('rejects malformed or ambiguous input', () => {
    for (const text of [
      '',
      '   ',
      'Paris',
      '48.8584',
      '48.8584,',
      ',2.2945',
      '48.8584, 2.2945, 100',
      '1 2 3',
      '1 2 3 4 5',
      '48.8584N 2.2945N',
      '48.8584E 2.2945W',
      '48.8584N 2.2945',
      '-48.8584S 2.2945E',
      'N48.8584S E2.2945',
      '48.5°30\'N 2°E',
      '48°N°2E',
      "48'51°N 2°17'E",
      '48.8584, abc',
      '1e5, 2',
      '48.8584 & 2.2945',
      'NaN, NaN',
      'Infinity, 0',
      '48,8584 2,2945',
    ]) {
      expect(parseCoordinates(text), `"${text}" should be rejected`).toBeNull();
    }
    expect(parseCoordinates('1'.repeat(300))).toBeNull();
  });
});
