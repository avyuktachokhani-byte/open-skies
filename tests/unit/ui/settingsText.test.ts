import { describe, expect, it } from 'vitest';
import { aircraftInfo } from '@/components/menu/aircraftInfo';
import { ACTION_GROUPS } from '@/components/settings/keyBindingEdit';
import {
  QUALITY_OPTIONS,
  TOUCH_CONTROL_OPTIONS,
  describeQualityInEffect,
  describeQualityTier,
  unitExample,
  unitSummary,
} from '@/components/settings/settingsText';
import { arrangeToolbar, COMPACT_MAX_BUTTONS } from '@/components/toolbar/arrange';
import { INPUT_ACTIONS } from '@/engine/input/bindings';
import { AUTO_MAX_LEVEL, QUALITY_CHOICES, TIER_SETTINGS } from '@/engine/world/quality';
import { TOUCH_CONTROLS_CHOICES } from '@/state/settingsStore';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import { AIRCRAFT_IDS } from '@/sim/types';

describe('graphics quality text', () => {
  it('offers every quality choice, auto first, each with a description', () => {
    expect(QUALITY_OPTIONS.map((option) => option.value)).toEqual([...QUALITY_CHOICES]);
    expect(QUALITY_OPTIONS[0].value).toBe('auto');
    for (const option of QUALITY_OPTIONS) {
      expect(option.description.length).toBeGreaterThan(40);
    }
  });

  it('describes each tier from the settings the engine really uses', () => {
    expect(describeQualityTier('low')).toBe(
      `${Math.round(TIER_SETTINGS.low.resolutionScale * 100)} % render resolution, no shadows, standard lighting, ` +
        `no edge smoothing, 20 m satellite imagery, buildings within ${TIER_SETTINGS.low.objectRadiusM / 1000} km.`,
    );
    expect(describeQualityTier('ultra')).toContain(`soft shadows (${TIER_SETTINGS.ultra.shadowMapSize} px)`);
    expect(describeQualityTier('high')).toContain('HDR lighting');
  });

  it('explains auto: where it starts and the frame rates it holds', () => {
    const auto = QUALITY_OPTIONS.find((option) => option.value === 'auto');
    expect(auto?.description).toMatch(/High on computers and Medium on phones/);
    expect(auto?.description).toMatch(/60 fps \(30 fps on touch devices\)/);
  });

  it('says what is in effect now', () => {
    expect(describeQualityInEffect('medium', null)).toBe('Medium.');
    expect(describeQualityInEffect('auto', 0)).toBe('Auto, at full detail for this device.');
    expect(describeQualityInEffect('auto', 3)).toBe(`Auto, lowered 3 of ${AUTO_MAX_LEVEL} steps to keep the frame rate.`);
  });
});

describe('units text', () => {
  it('shows the same flight state in each system', () => {
    expect(unitSummary('aviation')).toBe('kt · ft · fpm');
    expect(unitExample('aviation')).toBe('120 kt, 3,000 ft, +500 fpm');
    expect(unitExample('metric')).toBe('222 km/h, 914 m, +2.5 m/s');
    expect(unitExample('imperial')).toBe('138 mph, 3,000 ft, +500 fpm');
  });
});

describe('on-screen controls choices', () => {
  it('covers every stored value, each with a sentence', () => {
    expect(TOUCH_CONTROL_OPTIONS.map((option) => option.value)).toEqual([...TOUCH_CONTROLS_CHOICES]);
    for (const option of TOUCH_CONTROL_OPTIONS) {
      expect(option.description).toMatch(/\.$/);
    }
  });
});

describe('controls help groups', () => {
  it('lists every input action exactly once', () => {
    const listed = ACTION_GROUPS.flatMap((group) => group.actions);
    expect([...listed].sort()).toEqual([...INPUT_ACTIONS].sort());
  });
});

describe('aircraft picker', () => {
  it('shows the published figures with their sources for every type', () => {
    for (const id of AIRCRAFT_IDS) {
      const info = aircraftInfo(id, 'aviation');
      expect(info.name).toBe(AIRCRAFT_DATA[id].name);
      expect(info.thumbnail).toBe(`/thumbs/aircraft/${id}.png`);
      expect(info.headline.map((row) => row.id)).toEqual(['cruise', 'wingspan', 'engines']);
      expect(info.specs.map((row) => row.id).slice(0, 8)).toEqual([
        'engines',
        'mtow',
        'cruise',
        'stall',
        'ceiling',
        'climb',
        'wingspan',
        'length',
      ]);
      expect(info.sources.length).toBeGreaterThan(0);
      for (const source of info.sources) {
        expect(source.url).toMatch(/^https:\/\//);
      }
    }
  });

  it('formats the figures in the chosen units', () => {
    const c172 = AIRCRAFT_DATA.c172s.published;
    const aviation = aircraftInfo('c172s', 'aviation');
    const metric = aircraftInfo('c172s', 'metric');
    const imperial = aircraftInfo('c172s', 'imperial');
    const value = (info: typeof aviation, id: string) => info.specs.find((row) => row.id === id)?.value;

    expect(aviation.headline[0].value).toBe(`${c172.cruiseKtas} kt`);
    expect(metric.headline[0].value).toMatch(/ km\/h$/);
    expect(imperial.headline[0].value).toMatch(/ mph$/);
    expect(value(aviation, 'climb')).toBe(`${c172.climbRateFpm} fpm`);
    expect(value(metric, 'climb')).toMatch(/ m\/s$/);
    expect(value(imperial, 'mtow')).toMatch(/^[\d,]+ lb$/);
    expect(value(metric, 'mtow')).toMatch(/^[\d,]+ kg \([\d,]+ lb\)$/);
  });

  it('gives jets their cruise Mach and flight level', () => {
    const a320 = aircraftInfo('a320neo', 'aviation');
    expect(a320.headline[0].value).toBe(`Mach ${AIRCRAFT_DATA.a320neo.published.cruiseMach?.toFixed(2)}`);
    expect(a320.specs.find((row) => row.id === 'cruise')?.value).toMatch(/at FL\d{3}$/);
  });
});

describe('toolbar arrangement', () => {
  const item = (order: number, pinned = false) => ({ order, pinned });

  it('orders the buttons left to right', () => {
    const { bar, more } = arrangeToolbar([item(90, true), item(10, true), item(80)], false);
    expect(bar.map((entry) => entry.order)).toEqual([10, 80, 90]);
    expect(more).toEqual([]);
  });

  it('keeps everything on the bar on a phone while it fits', () => {
    const items = [item(10, true), item(20), item(80), item(90, true)];
    expect(items).toHaveLength(COMPACT_MAX_BUTTONS);
    expect(arrangeToolbar(items, true).more).toEqual([]);
  });

  it('moves the unpinned buttons into "More" on a phone when there are too many', () => {
    const items = [item(10, true), item(20), item(40), item(60), item(80), item(90, true)];
    const { bar, more } = arrangeToolbar(items, true);
    expect(bar.map((entry) => entry.order)).toEqual([10, 90]);
    expect(more.map((entry) => entry.order)).toEqual([20, 40, 60, 80]);
    // Desktop keeps them all.
    expect(arrangeToolbar(items, false).bar).toHaveLength(6);
  });
});
