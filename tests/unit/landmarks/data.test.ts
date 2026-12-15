import { describe, expect, it } from 'vitest';
import { LANDMARKS, LANDMARKS_BY_ID, LANDMARK_REGIONS, landmarkById } from '@/data/landmarks';
import { LANDMARK_VERIFICATION } from '@/data/landmarkVerification';

/** The owner's list, verbatim: name, lat, lon (degrees, south / west negative). */
const OWNER_LIST: [string, number, number][] = [
  ['Manhattan / Empire State Building', 40.7484, -73.9857],
  ['Statue of Liberty', 40.6892, -74.0445],
  ['Golden Gate Bridge', 37.8199, -122.4783],
  ['Grand Canyon', 36.1069, -112.1129],
  ['Hollywood Sign', 34.1341, -118.3215],
  ['Las Vegas Strip', 36.1147, -115.1728],
  ['Niagara Falls', 43.0799, -79.0747],
  ['CN Tower', 43.6426, -79.3871],
  ['Chichén Itzá', 20.6843, -88.5678],
  ['Christ the Redeemer', -22.9519, -43.2105],
  ['Machu Picchu', -13.1631, -72.545],
  ['Iguazu Falls', -25.6953, -54.4367],
  ['Eiffel Tower', 48.8584, 2.2945],
  ['Big Ben / Westminster', 51.5007, -0.1246],
  ['Tower Bridge', 51.5055, -0.0754],
  ['Stonehenge', 51.1789, -1.8262],
  ['Mont-Saint-Michel', 48.6361, -1.5115],
  ['Colosseum', 41.8902, 12.4922],
  ['St. Peter’s Basilica', 41.9022, 12.4539],
  ['Leaning Tower of Pisa', 43.723, 10.3966],
  ['Venice / St Mark’s', 45.4341, 12.3388],
  ['Sagrada Família', 41.4036, 2.1744],
  ['Acropolis', 37.9715, 23.7267],
  ['Santorini (Oia)', 36.4618, 25.3753],
  ['Brandenburg Gate', 52.5163, 13.3777],
  ['Neuschwanstein Castle', 47.5576, 10.7498],
  ['Matterhorn', 45.9763, 7.6586],
  ['St. Basil’s / Red Square', 55.7525, 37.6231],
  ['Hagia Sophia', 41.0086, 28.9802],
  ['Pyramids of Giza', 29.9792, 31.1342],
  ['Petra', 30.3285, 35.4444],
  ['Jerusalem Old City', 31.778, 35.2354],
  ['Burj Khalifa', 25.1972, 55.2744],
  ['Palm Jumeirah', 25.1124, 55.139],
  ['Table Mountain', -33.9628, 18.4098],
  ['Victoria Falls', -17.9243, 25.8572],
  ['Taj Mahal', 27.1751, 78.0421],
  ['Gateway of India', 18.922, 72.8347],
  ['Mount Everest', 27.9881, 86.925],
  ['Great Wall (Mutianyu)', 40.4319, 116.5704],
  ['Forbidden City', 39.9163, 116.3972],
  ['Shanghai Bund / Oriental Pearl', 31.2397, 121.4998],
  ['Victoria Harbour, Hong Kong', 22.2934, 114.1694],
  ['Mount Fuji', 35.3606, 138.7274],
  ['Tokyo Tower', 35.6586, 139.7454],
  ['Angkor Wat', 13.4125, 103.867],
  ['Marina Bay Sands', 1.2834, 103.8607],
  ['Petronas Towers', 3.1579, 101.7116],
  ['Sydney Opera House', -33.8568, 151.2153],
  ['Uluru', -25.3444, 131.0369],
];

describe('landmark data', () => {
  it('has the owner’s 50 places, in the owner’s order, at the owner’s coordinates unless a verified fix moved one', () => {
    expect(LANDMARKS).toHaveLength(50);
    LANDMARKS.forEach((landmark, index) => {
      const [name, lat, lon] = OWNER_LIST[index];
      expect(landmark.name).toBe(name);
      // The verification record keeps the owner's coordinate; the one in use is its fix, if any.
      const record = LANDMARK_VERIFICATION[landmark.id];
      expect(Math.abs(record.given.latDeg - lat)).toBeLessThan(1e-9);
      expect(Math.abs(record.given.lonDeg - lon)).toBeLessThan(1e-9);
      const used = record.fixed ?? { latDeg: lat, lonDeg: lon };
      expect(Math.abs(landmark.latDeg - used.latDeg)).toBeLessThan(1e-9);
      expect(Math.abs(landmark.lonDeg - used.lonDeg)).toBeLessThan(1e-9);
    });
  });

  it('has unique kebab-case ids and complete records', () => {
    const ids = LANDMARKS.map((landmark) => landmark.id);
    expect(new Set(ids).size).toBe(50);
    for (const landmark of LANDMARKS) {
      expect(landmark.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(LANDMARK_REGIONS).toContain(landmark.region);
      expect(['structure', 'natural', 'mixed']).toContain(landmark.kind);
      expect(landmark.country.length).toBeGreaterThan(1);
      expect(landmark.description.length).toBeGreaterThan(20);
      expect(landmark.description.length).toBeLessThan(120);
      expect(landmark.description).not.toContain('\n');
      // A first view, chosen by looking at each place (heading, distance, height, aim).
      const view = landmark.suggestedView;
      expect(view, landmark.id).toBeDefined();
      expect(view?.headingDeg).toBeGreaterThanOrEqual(0);
      expect(view?.headingDeg).toBeLessThan(360);
      expect(view?.distanceM).toBeGreaterThanOrEqual(300);
      expect(view?.distanceM).toBeLessThanOrEqual(20_000);
      expect(view?.aglM).toBeGreaterThanOrEqual(50);
      expect(view?.aglM).toBeLessThanOrEqual(2_000);
      expect(view?.targetAglM).toBeGreaterThanOrEqual(0);
      expect(view?.targetAglM).toBeLessThan(900);
      expect(LANDMARKS_BY_ID.get(landmark.id)).toBe(landmark);
      expect(landmarkById(landmark.id)).toBe(landmark);
    }
    expect(() => landmarkById('atlantis')).toThrow(/Unknown landmark/);
  });

  it('groups the places by the regions of the owner’s list', () => {
    const count = (region: string) => LANDMARKS.filter((landmark) => landmark.region === region).length;
    expect(count('Americas')).toBe(12);
    expect(count('Europe')).toBe(17);
    expect(count('Middle East & Africa')).toBe(7);
    expect(count('Asia')).toBe(12);
    expect(count('Oceania')).toBe(2);
  });

  it('marks the purely natural places as terrain-only', () => {
    const natural = LANDMARKS.filter((landmark) => landmark.kind === 'natural').map((landmark) => landmark.id);
    expect(natural.sort()).toEqual(
      ['grand-canyon', 'matterhorn', 'table-mountain', 'mount-everest', 'mount-fuji', 'uluru'].sort(),
    );
    // Elevation data shows a waterfall only as a cliff: the falling water is modelled.
    for (const id of ['niagara-falls', 'iguazu-falls', 'victoria-falls']) {
      expect(landmarkById(id).kind).toBe('mixed');
    }
  });
});
