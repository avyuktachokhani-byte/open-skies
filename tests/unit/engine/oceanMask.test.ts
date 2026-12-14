import { describe, expect, it } from 'vitest';
import { openWaterLevel } from '@/engine/world/terrain/oceanMask';

/**
 * The mask decides where terrain is clamped to the water surface. "Open water" must never
 * include land that lies below sea level, and it must include the open ocean everywhere.
 */
describe('open-water mask', () => {
  it('is sea level (0 m) on the open ocean and in the large seas', () => {
    const water: [string, number, number][] = [
      ['mid-Pacific', 0, -150],
      ['North Atlantic', 40, -40],
      ['Southern Ocean', -60, 100],
      ['North Sea', 56, 3],
      ['Mediterranean', 35, 18],
      ['Black Sea', 43.5, 34],
      ['Arctic Ocean at the pole', 89.9, 0],
      ['Gulf of Mexico', 25, -90],
    ];
    for (const [name, lat, lon] of water) {
      expect(openWaterLevel(lat, lon), name).toBe(0);
    }
  });

  it('is the Caspian level (-28 m) on the Caspian Sea, but not in Baku', () => {
    expect(openWaterLevel(42, 50.5)).toBe(-28);
    expect(openWaterLevel(40.4093, 49.8671)).toBeNull();
  });

  it('is not open water on land below sea level or on inland lakes', () => {
    const land: [string, number, number][] = [
      ['Dead Sea surface', 31.5, 35.48],
      ['Dead Sea shore', 31.56, 35.4],
      ['Badwater Basin, Death Valley', 36.2296, -116.7677],
      ['Zuidplaspolder, Netherlands', 51.98, 4.62],
      ['Flevoland polder', 52.45, 5.55],
      ['Amsterdam Schiphol', 52.3105, 4.7683],
      ['Salton Sea', 33.3, -115.8],
      ['Lake Assal', 11.66, 42.41],
      ['Qattara Depression', 30, 27.5],
      ['New Orleans', 29.98, -90.05],
      ['Lake Superior', 47.7, -87.5],
      ['Everest', 27.9881, 86.925],
      ['South Pole', -89.9, 0],
    ];
    for (const [name, lat, lon] of land) {
      expect(openWaterLevel(lat, lon), name).toBeNull();
    }
  });
});
