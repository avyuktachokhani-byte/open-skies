/**
 * How the exterior fighter models are posed from the flight state (src/engine/render/fighterPose.ts):
 * control-surface angles from the manifest gains, nozzle petals, the afterburner flame of the
 * player's aircraft (shown only while the engine reports it lit) and of remote aircraft (derived
 * from the transmitted lever against the type's MIL detent), and the canopy.
 */
import { describe, expect, it } from 'vitest';
import { AIRCRAFT_MODELS } from '@/data/modelManifest';
import {
  NEUTRAL_COMMANDS,
  canopyOpening,
  flameState,
  leverDetentOf,
  nozzleForPowerLevel,
  nozzlePetalDeg,
  remoteEngineState,
  surfaceAngleDeg,
} from '@/engine/render/fighterPose';
import { CIVIL_AIRCRAFT_IDS, FIGHTER_IDS } from '@/sim/types';

describe('afterburner flame', () => {
  it('is drawn only while the afterburner is lit, longer with more afterburner', () => {
    expect(flameState('off', 1, 0).show).toBe(false);
    expect(flameState('lighting', 1, 0).show).toBe(false);
    expect(flameState(undefined, 1, 0).show).toBe(false);
    const min = flameState('lit', 0, 0);
    const max = flameState('lit', 1, 0);
    expect(min.show).toBe(true);
    expect(max.show).toBe(true);
    expect(max.length).toBeGreaterThan(min.length);
    for (let t = 0; t < 2; t += 0.01) {
      const s = flameState('lit', 0.5, t);
      expect(Number.isFinite(s.length) && Number.isFinite(s.radius)).toBe(true);
      expect(s.length).toBeGreaterThan(0);
      expect(s.radius).toBeGreaterThan(0);
    }
    expect(flameState('lit', Number.NaN, 0).show).toBe(true);
    expect(Number.isFinite(flameState('lit', Number.NaN, 0).length)).toBe(true);
  });
});

describe('remote aircraft engine state', () => {
  it('lights the afterburner only beyond the MIL detent of a fighter', () => {
    for (const id of FIGHTER_IDS) {
      const detent = leverDetentOf(id);
      expect(detent, id).not.toBeNull();
      const d = detent ?? 0;
      expect(remoteEngineState(id, d - 0.02).afterburner).toBe('off');
      expect(remoteEngineState(id, d - 0.02).afterburnerFraction).toBe(0);
      const full = remoteEngineState(id, 1);
      expect(full.afterburner).toBe('lit');
      expect(full.afterburnerFraction).toBeCloseTo(1, 6);
      expect(full.nozzle).toBeCloseTo(1, 6);
      expect(remoteEngineState(id, Number.NaN).afterburner).toBe('off');
    }
  });

  it('never lights anything on a civil type', () => {
    for (const id of CIVIL_AIRCRAFT_IDS) {
      expect(leverDetentOf(id)).toBeNull();
      expect(remoteEngineState(id, 1)).toEqual({ afterburner: 'off', afterburnerFraction: 0, nozzle: undefined });
    }
  });
});

describe('nozzle', () => {
  it('is open at idle, nearly closed at MIL and opens again through the afterburner range', () => {
    expect(nozzleForPowerLevel(0)).toBeCloseTo(0.75, 6);
    expect(nozzleForPowerLevel(50)).toBeCloseTo(0.15, 6);
    expect(nozzleForPowerLevel(100)).toBeCloseTo(1, 6);
    expect(nozzleForPowerLevel(-10)).toBeCloseTo(0.75, 6);
    expect(nozzleForPowerLevel(500)).toBeCloseTo(1, 6);
  });

  it('petals stay at rest without a reported opening and turn with it otherwise', () => {
    for (const id of FIGHTER_IDS) {
      const fighter = AIRCRAFT_MODELS[id].fighter;
      expect(fighter, id).toBeDefined();
      for (const n of fighter?.nozzles ?? []) {
        expect(nozzlePetalDeg(n, undefined)).toBe(0);
        expect(nozzlePetalDeg(n, Number.NaN)).toBe(0);
        expect(nozzlePetalDeg(n, n.restOpening)).toBeCloseTo(0, 9);
        expect(Math.sign(nozzlePetalDeg(n, 1) - nozzlePetalDeg(n, 0))).toBe(Math.sign(n.degPerUnit));
      }
    }
  });
});

describe('control surfaces', () => {
  it('rest at neutral commands and stay within their limits at full deflection', () => {
    for (const id of FIGHTER_IDS) {
      for (const s of AIRCRAFT_MODELS[id].fighter?.surfaces ?? []) {
        const name = `${id} ${s.node}`;
        expect(surfaceAngleDeg(s, NEUTRAL_COMMANDS), name).toBeCloseTo(0, 9);
        for (const v of [-1, 1]) {
          const a = surfaceAngleDeg(s, { pitch: v, roll: v, yaw: v, flapDeg: 40 * v, speedbrake: v, lefDeg: 30 * v });
          expect(a, name).toBeGreaterThanOrEqual(s.minDeg);
          expect(a, name).toBeLessThanOrEqual(s.maxDeg);
        }
        expect(Number.isFinite(surfaceAngleDeg(s, { ...NEUTRAL_COMMANDS, pitch: Number.NaN }))).toBe(true);
      }
    }
  });
});

describe('canopy', () => {
  it('opens only on the ground, stopped, with the engine stopped', () => {
    expect(canopyOpening(true, 0, 0)).toBe(1);
    expect(canopyOpening(true, 0, 60)).toBe(0);
    expect(canopyOpening(true, 5, 0)).toBe(0);
    expect(canopyOpening(false, 0, 0)).toBe(0);
  });
});
