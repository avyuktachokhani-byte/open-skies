/**
 * Afterburning turbofan (design.md section 3): thrust against Mach and altitude for idle, MIL (dry)
 * and MAX (wet), and the engine power-level dynamics of the NASA TP-1538 F-16 simulation with an
 * afterburner light-off delay and segment staging added.
 *
 * Sources:
 *  - Thrust lapse: Mattingly, Heiser & Pratt, "Aircraft Engine Design" (AIAA, 2nd ed., 2002, ISBN
 *    1-56347-538-3), sec. 2.3.2, low-bypass mixed-flow turbofan (theta0 / delta0 form,
 *    throttle-ratio break, eq. 2.54). The dry lapse adds a ram-drag term (`dryLapse`), derived from
 *    net thrust = mdot (V9 - V0) at fixed corrected flow (see `AfterburningEngineParams.dryRamDrag`;
 *    not a printed equation of the book), FIT to the TP-1538 MIL table below, which ends at Mach 1.0:
 *    above Mach 1.0 the MIL thrust of all five jets is an extrapolation with no published data behind
 *    it.
 *  - Inlet recovery: MIL-E-5008B reference recovery 1 - 0.075 (M - 1)^1.35 (the same book eq. 4.12c,
 *    which its lapse equations assume) and the normal-shock total-pressure ratio of a pitot inlet
 *    (sec. 10.2.3); thrust scales with their ratio (airflow at constant corrected flow, eq. 10.16).
 *  - Idle thrust shape and the F-16's MIL / MAX table below Mach 1: NASA TP-1538 (Nguyen et al.,
 *    1979) Table VI, F100 engine of the F-16A, normalised by its static values. Only the SHAPE is
 *    taken from it; absolute thrust is each engine's published static rating times the type's
 *    installed fraction (`installedDry` / `installedWet`: the published ratings are test-bed,
 *    uninstalled figures; see the model files for each value and its source).
 *  - Power-level law: TP-1538 Fig. 66 / App. B (also Stevens & Lewis, "Aircraft Control and
 *    Simulation"): P in 0..100, 50 = MIL; first-order lag 1/tau = 1.0 /s for dP <= 25 falling to
 *    0.1 /s at dP >= 50; 5 /s in afterburner.
 *  - Afterburner light-off ~0.4 s and ~4 s from MIL to full MAX: NASA (Burcham & Pai), F100
 *    augmentor transient flight tests (NTRS 19860015882). PUBLISHED for the F100 only; the same
 *    timing is an ESTIMATE for the other engines (no figure found for them).
 *
 * Pure and allocation-free after construction.
 */

import type { Atmosphere } from '../atmosphere';
import type { AfterburningEngineParams } from './params';

const FT = 0.3048;
const P0 = 101325;
/** ISA pressure ratio at 50 000 ft (15 240 m): above it every table value is scaled with delta. */
const DELTA_50KFT = 0.1145;

/**
 * TP-1538 Table VI IDLE thrust divided by the F100's MIL static thrust (12 640 lbf, the Mach 0
 * extrapolation of its MIL row) — design.md 3.2. Rows: Mach 0.2, 0.4, 0.6, 0.8, 1.0; columns:
 * 0, 10, 20, 30, 40, 50 kft. Negative = net drag of an idling engine (ram drag).
 */
const IDLE_MACH = [0.2, 0.4, 0.6, 0.8, 1.0];
const TABLE_ALT_FT = [0, 10000, 20000, 30000, 40000, 50000];
const IDLE_SHARE: readonly (readonly number[])[] = [
  [0.0502, 0.0336, 0.0546, 0.0799, 0.1052, 0.1345],
  [0.0047, 0.002, 0.0273, 0.0597, 0.0894, 0.1206],
  [-0.0807, -0.0562, -0.0237, 0.0277, 0.072, 0.1076],
  [-0.2136, -0.1503, -0.1028, -0.0195, 0.0475, 0.087],
  [-0.2848, -0.1108, -0.0471, -0.0271, -0.0158, 0.0554],
];

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Index i and fraction t with xs[i] <= x <= xs[i+1] (clamped to the table). */
function bracket(xs: readonly number[], x: number, out: { i: number; t: number }): void {
  const n = xs.length;
  if (!(x > xs[0])) {
    out.i = 0;
    out.t = 0;
    return;
  }
  if (x >= xs[n - 1]) {
    out.i = n - 2;
    out.t = 1;
    return;
  }
  let i = 0;
  while (i < n - 2 && x > xs[i + 1]) i++;
  out.i = i;
  out.t = (x - xs[i]) / (xs[i + 1] - xs[i]);
}

/** Mattingly's thrust lapse for a throttle ratio and slope (net, installed form; may be negative before clamping). */
export function mattinglyLapse(theta0: number, delta0: number, throttleRatio: number, slope: number): number {
  return theta0 <= throttleRatio ? delta0 : delta0 * (1 - (slope * (theta0 - throttleRatio)) / theta0);
}

/**
 * Dry (MIL) lapse: Mattingly's form less the ram drag of a low dry specific thrust,
 * delta0 (1 - ramDrag M sqrt(theta / theta0) - slope max(0, theta0 - TR) / theta0), where
 * M sqrt(theta / theta0) = M / sqrt(1 + 0.2 M^2). With ramDrag 0 it is `mattinglyLapse`. May be
 * negative before clamping.
 */
export function dryLapse(mach: number, theta0: number, delta0: number, throttleRatio: number, slope: number, ramDrag: number): number {
  const ram = ramDrag * (mach / Math.sqrt(1 + 0.2 * mach * mach));
  return theta0 <= throttleRatio ? delta0 * (1 - ram) : delta0 * (1 - ram - (slope * (theta0 - throttleRatio)) / theta0);
}

/** MIL-E-5008B reference inlet total-pressure recovery (Aircraft Engine Design eq. 4.12b-c). */
export function referenceRecovery(mach: number): number {
  return mach <= 1 ? 1 : 1 - 0.075 * Math.pow(mach - 1, 1.35);
}

/** Total-pressure ratio across a normal shock at a Mach number (gamma 1.4): the recovery of a pitot inlet. */
export function normalShockRecovery(mach: number): number {
  if (mach <= 1) return 1;
  const m2 = mach * mach;
  return Math.pow((2.4 * m2) / (0.4 * m2 + 2), 3.5) * Math.pow(2.4 / (2.8 * m2 - 0.4), 2.5);
}

/** Thrust factor of an inlet relative to the reference recovery the lapse equations assume. */
export function inletFactor(inlet: AfterburningEngineParams['inlet'], mach: number): number {
  return inlet === 'normal-shock' ? normalShockRecovery(mach) / referenceRecovery(mach) : 1;
}

/** Commanded power level 0..100 for a lever position (TP-1538: 0..detent = idle..MIL, detent..1 = afterburner). */
export function commandedPowerLevel(lever: number, detent: number): number {
  const l = clamp(lever, 0, 1);
  return l <= detent ? (50 * l) / detent : 50 + (50 * (l - detent)) / (1 - detent);
}

/** TP-1538 engine time constant inverse (1/s) for a power-level step dp. */
export function powerRate(dp: number): number {
  return dp <= 25 ? 1.0 : dp >= 50 ? 0.1 : 1.9 - 0.036 * dp;
}

export type AfterburnerState = 'off' | 'lighting' | 'lit';

/** Thrust at the three power settings for one flight condition, N (whole aircraft). */
export interface ThrustLevels {
  idle: number;
  mil: number;
  max: number;
}

export class AfterburningEngine {
  readonly params: AfterburningEngineParams;
  /** Whole-aircraft installed static thrust (published ratings x installed fractions), N. */
  private readonly maxStaticN: number;
  private readonly milStaticN: number;
  private readonly scratch = { i: 0, t: 0 };
  private readonly scratch2 = { i: 0, t: 0 };
  /**
   * The last condition `levels` was asked for and its answer: the flight model asks twice per step
   * at the same Mach and air (power fraction, then forces), and the second call copies these.
   */
  private lastMach = Number.NaN;
  private lastTemperatureK = Number.NaN;
  private lastPressurePa = Number.NaN;
  private lastIdle = 0;
  private lastMil = 0;
  private lastMax = 0;

  /** Power level 0..100 (50 = MIL). */
  power = 0;
  afterburner: AfterburnerState = 'off';
  private lightTimer = 0;
  /** Last commanded power level (for telemetry). */
  commanded = 0;

  constructor(params: AfterburningEngineParams, count: number, maxKn: number, milKn: number) {
    if (!(params.leverDetent > 0 && params.leverDetent < 1)) throw new Error('afterburning engine: the MIL detent must lie inside the lever travel');
    this.params = params;
    if (!(params.installedDry > 0 && params.installedDry <= 1 && params.installedWet > 0 && params.installedWet <= 1)) {
      throw new Error('afterburning engine: installed thrust fractions must lie in (0, 1]');
    }
    this.maxStaticN = count * maxKn * 1000 * params.installedWet;
    this.milStaticN = count * milKn * 1000 * params.installedDry;
  }

  /**
   * Thrust levels at a Mach number in an atmosphere (net, scaled to the installed static thrust).
   * Runs every physics step, so it keeps its doubles in locals: the bilinear table interpolations
   * are written out here rather than called, because a double returned from a call the JIT does not
   * inline is boxed on the heap (190-320 bytes less per step for the fighters under the test runner).
   */
  levels(mach: number, atmo: Atmosphere, out: ThrustLevels): ThrustLevels {
    if (mach === this.lastMach && atmo.temperatureK === this.lastTemperatureK && atmo.pressurePa === this.lastPressurePa) {
      out.idle = this.lastIdle;
      out.mil = this.lastMil;
      out.max = this.lastMax;
      return out;
    }
    const e = this.params;
    const m = mach > 0 ? mach : 0;
    const theta = atmo.temperatureK / 288.15;
    const delta = atmo.pressurePa / P0;
    const ram = 1 + 0.2 * m * m;
    const theta0 = theta * ram;
    const delta0 = delta * Math.pow(ram, 3.5);
    const wetLapse = clamp(mattinglyLapse(theta0, delta0, e.wetThrottleRatio, e.wetSlope), 0, e.maxLapse);
    const milLapse = clamp(dryLapse(m, theta0, delta0, e.dryThrottleRatio, e.drySlope, e.dryRamDrag), 0, e.maxLapse);
    // Pressure altitude from the static pressure (the tables are in pressure altitude).
    const altFt = pressureAltitudeFt(atmo.pressurePa);
    let milShare: number;
    let maxShare: number;
    const tab = e.normalisedTable;
    if (tab !== undefined) {
      const top = tab.mach[tab.mach.length - 1];
      const tm = m < top ? m : top;
      bracket(tab.mach, tm, this.scratch);
      const topAlt = tab.altFt[tab.altFt.length - 1];
      bracket(tab.altFt, altFt < topAlt ? altFt : topAlt, this.scratch2);
      const mi = this.scratch.i;
      const mt = this.scratch.t;
      const ai = this.scratch2.i;
      const at = this.scratch2.t;
      const mil0 = tab.mil[mi];
      const mil1 = tab.mil[mi + 1];
      const milA = mil0[ai] + (mil0[ai + 1] - mil0[ai]) * at;
      const milB = mil1[ai] + (mil1[ai + 1] - mil1[ai]) * at;
      milShare = milA + (milB - milA) * mt;
      const max0 = tab.max[mi];
      const max1 = tab.max[mi + 1];
      const maxA = max0[ai] + (max0[ai + 1] - max0[ai]) * at;
      const maxB = max1[ai] + (max1[ai + 1] - max1[ai]) * at;
      maxShare = maxA + (maxB - maxA) * mt;
      if (altFt > topAlt) {
        milShare *= delta / DELTA_50KFT;
        maxShare *= delta / DELTA_50KFT;
      }
      if (m > top) {
        // Beyond the table: the lapse formulas carry on from the table's last column (continuous there).
        const ramTop = 1 + 0.2 * top * top;
        const thetaTop = theta * ramTop;
        const deltaTop = delta * Math.pow(ramTop, 3.5);
        const wetTop = clamp(mattinglyLapse(thetaTop, deltaTop, e.wetThrottleRatio, e.wetSlope), 1e-6, e.maxLapse);
        const dryTop = clamp(dryLapse(top, thetaTop, deltaTop, e.dryThrottleRatio, e.drySlope, e.dryRamDrag), 1e-6, e.maxLapse);
        milShare *= milLapse / dryTop;
        maxShare *= wetLapse / wetTop;
      }
    } else {
      milShare = milLapse;
      maxShare = wetLapse;
    }

    // Idle thrust as a share of the MIL static rating (TP-1538 Table VI shape, design.md 3.2).
    const topIdleAlt = TABLE_ALT_FT[TABLE_ALT_FT.length - 1];
    bracket(TABLE_ALT_FT, altFt < topIdleAlt ? altFt : topIdleAlt, this.scratch2);
    const ai = this.scratch2.i;
    const at = this.scratch2.t;
    let idleShare: number;
    if (m <= 1.0) {
      bracket(IDLE_MACH, m, this.scratch);
      const mi = this.scratch.i;
      const r0 = IDLE_SHARE[mi];
      const r1 = IDLE_SHARE[mi + 1];
      const a = r0[ai] + (r0[ai + 1] - r0[ai]) * at;
      const b = r1[ai] + (r1[ai + 1] - r1[ai]) * at;
      idleShare = a + (b - a) * this.scratch.t;
    } else {
      // Extrapolated past Mach 1.0 with the Mach 0.8-1.0 slope, no lower than half the MIL lapse as drag.
      const r08 = IDLE_SHARE[3];
      const r10 = IDLE_SHARE[4];
      const at08 = r08[ai] + (r08[ai + 1] - r08[ai]) * at;
      const at10 = at08 + (r10[ai] + (r10[ai + 1] - r10[ai]) * at - at08);
      idleShare = Math.max(at10 + ((at10 - at08) / 0.2) * (m - 1.0), -0.5 * milLapse);
    }
    if (altFt > topIdleAlt) idleShare *= delta / DELTA_50KFT;

    // Inlet recovery relative to the reference the lapse (and the table, below Mach 1) assumes.
    const recovery = e.inlet === 'normal-shock' ? inletFactor(e.inlet, m) : 1;
    const mil = this.milStaticN * milShare * recovery;
    const max = Math.max(this.maxStaticN * maxShare * recovery, mil);
    const idle = Math.min(this.milStaticN * idleShare * recovery, 0.8 * mil);
    this.lastMach = mach;
    this.lastTemperatureK = atmo.temperatureK;
    this.lastPressurePa = atmo.pressurePa;
    this.lastIdle = idle;
    this.lastMil = mil;
    this.lastMax = max;
    out.mil = mil;
    out.max = max;
    out.idle = idle;
    return out;
  }

  /** Thrust for the current power level from the three levels (TP-1538 interpolation). */
  thrustAt(levels: ThrustLevels): number {
    const p = this.power;
    return p < 50 ? levels.idle + ((levels.mil - levels.idle) * p) / 50 : levels.mil + ((levels.max - levels.mil) * (p - 50)) / 50;
  }

  /** Installed static sea-level MAX thrust of the aircraft, N (the reference for `enginePower`). */
  get maxStaticThrustN(): number {
    return this.maxStaticN;
  }

  /** Engine at the steady state for a lever position (trimmed spawns). */
  setSteady(lever: number): void {
    const pc = commandedPowerLevel(lever, this.params.leverDetent);
    this.commanded = pc;
    this.power = pc;
    this.afterburner = pc > 50 ? 'lit' : 'off';
    this.lightTimer = 0;
  }

  /** Advance the power level by dt for a lever position. */
  update(dt: number, lever: number): void {
    const e = this.params;
    const pc = commandedPowerLevel(lever, e.leverDetent);
    this.commanded = pc;
    let p = this.power;
    if (this.afterburner === 'lit') {
      if (pc <= 50 || p < 50) {
        this.afterburner = 'off';
      } else {
        // In afterburner: 5 /s towards the command, the increase limited by segment staging.
        const step = (pc - p) * (1 - Math.exp(-5 * dt));
        const stage = (50 / e.abStagingS) * dt;
        p += step > stage ? stage : step;
        this.power = p;
        return;
      }
    }
    if (this.afterburner === 'lighting') {
      if (pc <= 50) {
        this.afterburner = 'off';
      } else {
        this.lightTimer += dt;
        if (this.lightTimer >= e.abLightDelayS) this.afterburner = 'lit';
        this.power = 50;
        return;
      }
    }
    // Core (dry) dynamics, TP-1538.
    let target: number;
    let rate: number;
    if (pc >= 50) {
      if (p >= 50) {
        target = pc;
        rate = 5;
      } else {
        target = 60;
        rate = powerRate(60 - p);
      }
    } else if (p >= 50) {
      target = 40;
      rate = 5;
    } else {
      target = pc;
      rate = powerRate(pc - p);
    }
    p += (target - p) * (1 - Math.exp(-rate * dt));
    if (pc > 50 && p >= 50) {
      // The core has reached MIL with the lever in the afterburner range: ignition sequence.
      p = 50;
      this.afterburner = 'lighting';
      this.lightTimer = 0;
    }
    this.power = p;
  }

  /** Core rotor speed, percent. */
  rpmPercent(): number {
    const e = this.params;
    const p = this.power < 50 ? this.power : 50;
    return e.coreRpmIdlePct + ((e.coreRpmMilPct - e.coreRpmIdlePct) * p) / 50;
  }

  /** Afterburner share 0..1 of the MIL..MAX range (0 unless lit). */
  afterburnerFraction(): number {
    return this.afterburner === 'lit' && this.power > 50 ? (this.power - 50) / 50 : 0;
  }

  /**
   * Exhaust-nozzle opening 0..1. Schematic (visual only): the shape of the F-16 NOZ POS behaviour
   * (open at idle, nearly closed at MIL, opening with afterburner), not a published schedule.
   */
  nozzle(): number {
    const p = this.power;
    return p <= 50 ? 0.15 + 0.6 * Math.max(0, 1 - p / 25) : 0.15 + (0.85 * (p - 50)) / 50;
  }

  reset(): void {
    this.power = 0;
    this.commanded = 0;
    this.afterburner = 'off';
    this.lightTimer = 0;
  }
}

/** ISA pressure altitude (ft) of a static pressure (troposphere and lower stratosphere). */
export function pressureAltitudeFt(pressurePa: number): number {
  const ratio = pressurePa / P0;
  // Troposphere: p/p0 = (1 - 6.5e-3 h / 288.15)^5.25588; above 11 km isothermal at 216.65 K.
  if (ratio >= 0.22336) return ((288.15 / 0.0065) * (1 - Math.pow(ratio, 1 / 5.255877))) / FT;
  return (11000 + (216.65 * 287.05287 * Math.log(0.22336 / ratio)) / 9.80665) / FT;
}
