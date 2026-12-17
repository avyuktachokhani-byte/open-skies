/**
 * Every fighter display paints from telemetry without failing and without drawing at a
 * non-finite position, in the states that matter (parked and cold, cruising, at full afterburner
 * over the limits), and the systems the simulation does not have stay dark.
 */
import { describe, expect, it } from 'vitest';
import { PAINTERS } from '@/engine/render/cockpit/instruments/painters';
import { createReadings, type InstrumentReadings } from '@/engine/render/cockpit/instruments/readings';
import { COCKPIT_LAYOUTS } from '@/engine/render/cockpit/layouts';
import { AIRCRAFT } from '@/sim/aircraft';
import { FIGHTER_IDS } from '@/sim/types';

interface Recording {
  calls: number;
  texts: string[];
  bad: string[];
}

/** A 2D context that records what is drawn and flags any non-finite number passed to it. */
function recordingContext(rec: Recording): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => undefined };
  const target: Record<string, unknown> = {};
  return new Proxy(target, {
    get(t, key: string) {
      if (key in t) return t[key];
      if (key === 'measureText') return (text: string) => ({ width: text.length * 7, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createConicGradient') return () => gradient;
      if (key === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (key === 'getLineDash') return () => [];
      return (...args: unknown[]) => {
        rec.calls++;
        if (key === 'fillText' || key === 'strokeText') rec.texts.push(String(args[0]));
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) rec.bad.push(`${key}(${args.map(String).join(', ')})`);
      };
    },
    set(t, key: string, value: unknown) {
      t[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function states(id: (typeof FIGHTER_IDS)[number]): [string, InstrumentReadings][] {
  const spec = AIRCRAFT[id];
  const cold = createReadings(spec);
  const cruise: InstrumentReadings = {
    ...cold,
    iasKt: 350,
    tasKt: 420,
    groundSpeedKt: 420,
    altFt: 15_000,
    pitchDeg: 3,
    rollDeg: -20,
    headingDeg: 271,
    trackDeg: 273,
    vsFpm: 1_200,
    alphaDeg: 4,
    betaDeg: 0.5,
    gLoad: 1.4,
    maxGLoad: 3.2,
    mach: 0.72,
    throttle: 0.6,
    enginePower: 0.7,
    engineRpm: 92,
    afterburner: 'off',
    afterburnerFraction: 0,
    nozzle: 0.2,
    powerLevel: 45,
    leverDetent: 0.77,
    lefDeg: 4,
    onGround: false,
  };
  const max: InstrumentReadings = {
    ...cruise,
    iasKt: 800,
    tasKt: 1_300,
    mach: 2.1,
    altFt: 45_000,
    gLoad: 9.6,
    maxGLoad: 9.6,
    alphaDeg: 26,
    pitchDeg: 89,
    rollDeg: 179,
    vsFpm: -30_000,
    throttle: 1,
    enginePower: 1,
    engineRpm: 104,
    afterburner: 'lit',
    afterburnerFraction: 1,
    nozzle: 1,
    powerLevel: 100,
    limiterActive: true,
    overspeed: true,
  };
  return [
    ['cold', cold],
    ['cruise', cruise],
    ['max', max],
  ];
}

describe.each(FIGHTER_IDS.map((id) => [id] as const))('%s fighter displays', (id) => {
  const layout = COCKPIT_LAYOUTS[id];
  const spec = AIRCRAFT[id];
  const faces = [
    ...layout.surfaces.flatMap((s) => s.faces.map((f) => ({ painter: s.painter, face: f.id }))),
    ...(layout.hmd === undefined ? [] : [{ painter: layout.hmd.painter, face: layout.hmd.face }]),
  ];

  it.each(['cold', 'cruise', 'max'])('paints every face (%s) at finite positions', (state) => {
    const readings = states(id).find(([name]) => name === state)?.[1];
    if (readings === undefined) throw new Error(state);
    for (const { painter, face } of faces) {
      const p = PAINTERS[painter][face];
      expect(p, `${painter}/${face}`).toBeDefined();
      const rec: Recording = { calls: 0, texts: [], bad: [] };
      p?.paint(recordingContext(rec), readings, spec);
      expect(rec.bad, `${face} ${state}`).toEqual([]);
      expect(rec.calls, `${face} ${state}`).toBeGreaterThan(0);
    }
  });

  it('shows the afterburner only when it burns, and the g and Mach of the moment', () => {
    const [, cruise] = states(id)[1];
    const [, max] = states(id)[2];
    const text = (r: InstrumentReadings): string => {
      const all: string[] = [];
      for (const { painter, face } of faces) {
        const rec: Recording = { calls: 0, texts: [], bad: [] };
        PAINTERS[painter][face]?.paint(recordingContext(rec), r, spec);
        all.push(...rec.texts);
      }
      return all.join(' ');
    };
    const dry = text(cruise);
    const wet = text(max);
    const abWord = id === 'su27' ? 'ФОРСАЖ' : 'AB';
    expect(wet).toContain(abWord);
    expect(dry.split(/\s+/)).not.toContain(abWord);
    // Mach and g are on the HUD / HMD / PCD (the Su-27's HUD and UAP gauge).
    expect(wet).toMatch(/2[.,]1/);
    expect(wet).toMatch(/9[.,]6/);
  });
});
