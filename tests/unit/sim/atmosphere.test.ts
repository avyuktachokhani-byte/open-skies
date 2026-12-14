import { describe, expect, it } from 'vitest';
import {
  ISA_SEA_LEVEL_DENSITY,
  ISA_SEA_LEVEL_SOUND_SPEED,
  casFromMach,
  casFromTas,
  easFromTas,
  geopotentialAltitude,
  isaAtmosphere,
  machFromCas,
  machFromTas,
  tasFromCas,
} from '@/sim/atmosphere';

const KT = 1852 / 3600;
const FT = 0.3048;

/**
 * Checkpoints from the ICAO Standard Atmosphere (Doc 7488) / US Standard Atmosphere 1976
 * tables, which are tabulated against GEOPOTENTIAL altitude. The function takes geometric
 * altitude, so each geopotential height H is converted with h = r H / (r - H), r = 6 356 766 m.
 */
const TABLE: { H: number; T: number; p: number; rho: number; a: number }[] = [
  { H: 0, T: 288.15, p: 101325, rho: 1.225, a: 340.294 },
  { H: 1000, T: 281.65, p: 89874.6, rho: 1.11164, a: 336.434 },
  { H: 2000, T: 275.15, p: 79495.2, rho: 1.00649, a: 332.529 },
  { H: 5000, T: 255.65, p: 54019.9, rho: 0.736116, a: 320.529 },
  { H: 8000, T: 236.15, p: 35599.8, rho: 0.525168, a: 308.063 },
  { H: 11000, T: 216.65, p: 22632.1, rho: 0.363918, a: 295.07 },
  { H: 15000, T: 216.65, p: 12044.6, rho: 0.193674, a: 295.07 },
  { H: 20000, T: 216.65, p: 5474.89, rho: 0.0880349, a: 295.07 },
];

function geometric(H: number): number {
  const r = 6356766;
  return (r * H) / (r - H);
}

describe('ISA atmosphere', () => {
  it.each(TABLE)('matches the standard table at H = $H m', ({ H, T, p, rho, a }) => {
    const atm = isaAtmosphere(geometric(H));
    expect(atm.temperatureK).toBeCloseTo(T, 2);
    expect(atm.pressurePa / p).toBeCloseTo(1, 4);
    expect(atm.densityKgM3 / rho).toBeCloseTo(1, 4);
    expect(atm.speedOfSoundMs).toBeCloseTo(a, 1);
  });

  it('converts geometric to geopotential altitude', () => {
    expect(geopotentialAltitude(0)).toBe(0);
    // 11 019 m geometric is 11 000 m geopotential (tropopause).
    expect(geopotentialAltitude(11019.07)).toBeCloseTo(11000, 0);
    expect(geopotentialAltitude(geometric(20000))).toBeCloseTo(20000, 6);
  });

  it('is continuous across the tropopause and the 20 km layer boundary', () => {
    for (const H of [11000, 20000]) {
      const below = isaAtmosphere(geometric(H) - 0.5);
      const above = isaAtmosphere(geometric(H) + 0.5);
      expect(above.pressurePa / below.pressurePa).toBeCloseTo(1, 3);
      expect(above.temperatureK).toBeCloseTo(below.temperatureK, 2);
    }
  });

  it('applies an ISA temperature deviation to temperature, density and sound speed but not pressure', () => {
    const std = isaAtmosphere(3000);
    const hot = isaAtmosphere(3000, 15);
    expect(hot.temperatureK).toBeCloseTo(std.temperatureK + 15, 9);
    expect(hot.pressurePa).toBe(std.pressurePa);
    expect(hot.densityKgM3 / std.densityKgM3).toBeCloseTo(std.temperatureK / hot.temperatureK, 9);
    expect(hot.speedOfSoundMs / std.speedOfSoundMs).toBeCloseTo(Math.sqrt(hot.temperatureK / std.temperatureK), 9);
  });

  it('fills a caller-supplied object without allocating a new one', () => {
    const out = { temperatureK: 0, pressurePa: 0, densityKgM3: 0, speedOfSoundMs: 0 };
    expect(isaAtmosphere(1000, 0, out)).toBe(out);
    expect(out.densityKgM3).toBeGreaterThan(1.1);
  });

  it('stays finite outside the modelled range', () => {
    for (const h of [-10000, 60000, 1e7]) {
      const atm = isaAtmosphere(h);
      expect(Number.isFinite(atm.densityKgM3) && atm.densityKgM3 > 0).toBe(true);
      expect(Number.isFinite(atm.speedOfSoundMs) && atm.speedOfSoundMs > 0).toBe(true);
    }
  });
});

describe('airspeed conversions', () => {
  it('has CAS = TAS = EAS at sea level in the standard atmosphere', () => {
    for (const kt of [40, 120, 250, 350]) {
      expect(casFromTas(kt * KT, 0) / KT).toBeCloseTo(kt, 6);
      expect(easFromTas(kt * KT, ISA_SEA_LEVEL_DENSITY) / KT).toBeCloseTo(kt, 9);
    }
  });

  /**
   * Reference values worked by hand from the isentropic pitot relations and the ISA table
   * (not by calling the code under test): Mach 0.78 at FL370 is 447 KTAS / 252.5 KCAS; Mach
   * 0.85 at FL390 is 488 KTAS / 265 KCAS; 250 KCAS at 10 000 ft is 288 KTAS (Mach 0.452);
   * 300 KCAS at FL300 is Mach 0.79 (the familiar 300 kt / Mach 0.78 crossover is near FL293).
   */
  it('matches known Mach / CAS / TAS triples', () => {
    const fl370 = isaAtmosphere(37000 * FT);
    expect((0.78 * fl370.speedOfSoundMs) / KT).toBeCloseTo(447.4, 0);
    expect(casFromMach(0.78, fl370.pressurePa) / KT).toBeGreaterThan(251);
    expect(casFromMach(0.78, fl370.pressurePa) / KT).toBeLessThan(254);

    const fl390 = isaAtmosphere(39000 * FT);
    expect((0.85 * fl390.speedOfSoundMs) / KT).toBeCloseTo(487.5, 0);
    expect(casFromMach(0.85, fl390.pressurePa) / KT).toBeGreaterThan(264);
    expect(casFromMach(0.85, fl390.pressurePa) / KT).toBeLessThan(267);

    expect(tasFromCas(250 * KT, 10000 * FT) / KT).toBeGreaterThan(286.5);
    expect(tasFromCas(250 * KT, 10000 * FT) / KT).toBeLessThan(289.5);
    expect(machFromTas(tasFromCas(250 * KT, 10000 * FT), 10000 * FT)).toBeCloseTo(0.452, 2);

    expect(machFromCas(300 * KT, isaAtmosphere(30000 * FT).pressurePa)).toBeCloseTo(0.789, 2);
  });

  it('round-trips CAS <-> Mach and CAS <-> TAS', () => {
    for (const alt of [0, 3000, 8000, 11500]) {
      const p = isaAtmosphere(alt).pressurePa;
      for (const mach of [0.1, 0.3, 0.6, 0.85]) {
        expect(machFromCas(casFromMach(mach, p), p)).toBeCloseTo(mach, 10);
      }
      for (const kt of [60, 180, 320]) {
        expect(casFromTas(tasFromCas(kt * KT, alt), alt) / KT).toBeCloseTo(kt, 8);
      }
    }
  });

  it('is zero at rest and has the sea-level sound speed as the Mach 1 calibrated airspeed', () => {
    expect(casFromMach(0, 101325)).toBe(0);
    expect(machFromCas(0, 101325)).toBe(0);
    expect(casFromMach(1, 101325)).toBeCloseTo(ISA_SEA_LEVEL_SOUND_SPEED, 6);
  });
});
