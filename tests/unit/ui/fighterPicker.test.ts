import { describe, expect, it } from 'vitest';
import { aircraftInfo } from '@/components/menu/aircraftInfo';
import { AIRCRAFT_DATA } from '@/sim/aircraft/data';
import { CIVIL_AIRCRAFT_IDS, FIGHTER_IDS } from '@/sim/types';

describe('aircraft picker: fighter jets', () => {
  const value = (info: ReturnType<typeof aircraftInfo>, id: string) => info.specs.find((row) => row.id === id)?.value ?? '';

  it('puts the civil types and the fighters in their own groups', () => {
    for (const id of CIVIL_AIRCRAFT_IDS) expect(aircraftInfo(id, 'aviation').group).toBe('civil');
    for (const id of FIGHTER_IDS) {
      const info = aircraftInfo(id, 'aviation');
      expect(info.group).toBe('fighter');
      expect(info.category).toMatch(/^(Single|Twin)-engine fighter$/);
    }
  });

  it('gives maximum Mach, ceiling, dry and wet thrust and the g limit of each fighter', () => {
    for (const id of FIGHTER_IDS) {
      const { published } = AIRCRAFT_DATA[id];
      const fighter = published.fighter;
      if (fighter === undefined) throw new Error(`${id} has no fighter figures`);
      const info = aircraftInfo(id, 'aviation');
      expect(info.headline[0]).toEqual({ id: 'cruise', label: 'Top speed', value: `Mach ${fighter.maxMach.toFixed(2)}` });
      expect(info.headline[2].value).toBe(`${published.engine.count} × afterburning turbofan`);
      expect(value(info, 'cruise')).toContain(`Mach ${fighter.maxMach.toFixed(2)}`);
      expect(info.specs.find((row) => row.id === 'cruise')?.label).toBe('Maximum speed');
      expect(value(info, 'ceiling')).toBe(`${published.serviceCeilingFt.toLocaleString('en-US')} ft`);
      expect(value(info, 'engines')).toMatch(/kN dry, .* kN with afterburner each$/);
      expect(value(info, 'engines')).toContain(published.engine.model);
      expect(value(info, 'gLimit')).toMatch(new RegExp(`^\\+${fighter.gLimitPos.toFixed(1).replace('.', '\\.')} g`));
      expect(value(info, 'aoaLimit').length).toBeGreaterThan(5);
    }
  });

  it('never shows an unpublished fighter figure as a published one', () => {
    for (const id of FIGHTER_IDS) {
      const fighter = AIRCRAFT_DATA[id].published.fighter;
      if (fighter === undefined) throw new Error(id);
      const info = aircraftInfo(id, 'metric');
      const stall = value(info, 'stall');
      const climb = value(info, 'climb');
      for (const note of fighter.notPublished) {
        if (note.field === 'stallCleanKt' || note.field === 'stallLandingKt') {
          expect(stall).toMatch(/derived|estimate|design point|not published/);
        }
        if (note.field === 'climbRateFpm') {
          expect(climb).toMatch(/derived|estimate|design point|not published/);
        }
      }
      // No NaN ever reaches the screen.
      for (const row of info.specs) expect(row.value, `${id} ${row.id}`).not.toMatch(/NaN/);
    }
  });

  it('marks the figures whose only source is C grade as unverified, and no others', () => {
    expect(value(aircraftInfo('f16c', 'aviation'), 'climb')).toBe('50,000 fpm (unverified)');
    expect(value(aircraftInfo('fa18e', 'aviation'), 'climb')).toMatch(/\(unverified\)$/);
    const typhoon = aircraftInfo('typhoon', 'metric');
    expect(value(typhoon, 'climb')).toMatch(/\(unverified\)$/);
    expect(value(typhoon, 'cruise')).toMatch(/at sea level \(unverified\)$/);
    // B-grade figures carry no mark.
    expect(value(aircraftInfo('su27', 'metric'), 'climb')).not.toContain('unverified');
    expect(value(aircraftInfo('f16c', 'aviation'), 'cruise')).not.toContain('unverified');
    expect(value(aircraftInfo('fa18e', 'aviation'), 'cruise')).not.toContain('unverified');
  });

  it('converts the fighter figures to the chosen units', () => {
    const metric = aircraftInfo('su27', 'metric');
    const imperial = aircraftInfo('su27', 'imperial');
    expect(value(metric, 'ceiling')).toMatch(/ m$/);
    expect(value(imperial, 'ceiling')).toMatch(/ ft$/);
    expect(value(metric, 'cruise')).toMatch(/km\/h true airspeed at sea level$/);
  });
});
