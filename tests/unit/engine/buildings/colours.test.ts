import { describe, expect, it } from 'vitest';
import { buildingColours, buildingHash, parseColour } from '@/engine/world/buildings/colours';

/** Chroma (max - min channel, 0..1): how far from grey a colour is. */
function chroma([r, g, b]: [number, number, number]): number {
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

describe('parseColour', () => {
  it('reads hex colours and CSS names the way OSM writes them', () => {
    expect(parseColour('#b4a995')).toEqual([180, 169, 149]);
    expect(parseColour('#FA0')).toEqual([255, 170, 0]);
    expect(parseColour('b4a995')).toEqual([180, 169, 149]);
    expect(parseColour('tan')).toEqual([210, 180, 140]);
    expect(parseColour(' Light Blue ')).toEqual([173, 216, 230]);
    expect(parseColour('brick and glass')).toBeNull();
  });
});

describe('buildingHash', () => {
  it('is stable and spreads neighbouring ids', () => {
    expect(buildingHash(28322680, 12)).toBe(buildingHash(28322680, 12));
    const values = new Set<number>();
    for (let id = 1; id <= 200; id += 1) {
      values.add(buildingHash(id, 0) % 12);
    }
    expect(values.size).toBe(12);
    expect(buildingHash(15398138620, 0)).not.toBe(buildingHash(15398138620, 1));
  });
});

describe('buildingColours', () => {
  it('is deterministic and muted, with a darker roof', () => {
    for (let id = 0; id < 500; id += 1) {
      const hash = buildingHash(id * 7919, 0);
      const colours = buildingColours(null, hash);
      expect(buildingColours(null, hash)).toEqual(colours);
      // The most colourful palette entry is an old brick (chroma about 0.33).
      expect(chroma(colours.facade)).toBeLessThan(0.35);
      expect(luminance(colours.roof)).toBeLessThan(luminance(colours.facade));
    }
  });

  it('tones loud OSM colours down but keeps their hue', () => {
    const red = buildingColours('red', 1234);
    expect(chroma(red.facade)).toBeLessThan(0.35);
    expect(red.facade[0]).toBeGreaterThan(red.facade[2]);
    const black = buildingColours('#000000', 1234);
    expect(luminance(black.facade)).toBeGreaterThan(60);
    const white = buildingColours('white', 1234);
    expect(luminance(white.facade)).toBeLessThan(245);
  });
});
