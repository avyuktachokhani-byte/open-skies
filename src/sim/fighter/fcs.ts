/**
 * Fighter flight-control laws (design.md section 4).
 *
 * Fly-by-wire (F-16C, F/A-18E, F-35A, Typhoon), Realistic handling:
 *  - pitch: the stick commands load factor blended with angle of attack at low dynamic pressure
 *    (a C*-like command), through a PI outer loop whose plant pole is cancelled and a pitch-rate
 *    inner loop by nonlinear dynamic inversion (NDI) of the model's own pitching moment; the type's
 *    g limiter and angle-of-attack limiter act on the command (F-16: the NASA TP-1538 limiter,
 *    -0.322 g/deg above 15 deg and -1.322 g/deg above 20.4 deg AoA);
 *  - roll: the stick commands a stability-axis roll rate (the type's maximum, faded with AoA and at
 *    low dynamic pressure); yaw: sideslip feedback and turn coordination, the pedals command
 *    sideslip; aileron and rudder by NDI of the rolling and yawing moments together;
 *  - weight on wheels: direct surface control (the F-16 FLCS is in direct mode on the ground);
 *    after lift-off the law blends in over 0.5 s.
 * Su-27 SDU (Realistic): stick to stabilator through pitch-rate and AoA feedback placed for a
 * well-damped short period at every flight condition (the stick gearing scales with the flight
 * condition, as the real automatic gearing does), a limiting system that holds the stick's g
 * demand to the g limit and the AoA target to the AoA limit (the real ОПР / СОС-2), mechanical
 * flaperon roll with a roll damper and an authority limit at high dynamic pressure, rudder with a
 * yaw damper and roll-yaw crossfeed, pedal travel halved above 600 km/h with the gear up; TAKEOFF-
 * LANDING mode (gear down): pitch-rate feedback and the AoA pushback only.
 * Assisted handling (all five): the project's attitude-hold law (as for the civil types) turned
 * into pitch / roll / yaw rate demands, limited to the same g and AoA limits, flown through the
 * NDI inner loops.
 *
 * Gains and shaping are ESTIMATES (design.md 4.1-4.7). The class allocates nothing per step.
 */

import type { AssistedParams } from '../modelParams';
import type { FighterControlParams } from './params';

const DEG = Math.PI / 180;
const KMH = 1 / 3.6;
/** Range of the load-factor trim (g either way of 1 g; ESTIMATE: enough to trim out a few tenths of a g). */
const NZ_TRIM_MAX = 0.5;
/**
 * Lead (s) of the predictive g limiter: the load factor this far ahead at the present onset rate
 * is held inside the limits (DESIGN CHOICE, set so that full-stick pulls stay within +-0.2 g of
 * the limit across the envelope: tests/unit/sim/fighters/glimit.test.ts).
 */
const NZ_LEAD_S = 0.2;
/**
 * Assisted on the wheels: full back stick rotates at this pitch rate (ESTIMATE). A fighter in
 * afterburner gains about 20 kt a second on the runway, so the airliner-like 3 deg/s of the civil
 * law would only leave the ground some 40 kt past the usual lift-off speed.
 */
const GROUND_ROTATION_DEG_S = 6;

/**
 * Positive limit load factor at a mass: `limitG`, or with a weight schedule (F/A-18E) `limitG` up
 * to `fullLimitUpToKg`, then falling linearly in mass to `limitAtMtowG` at MTOW.
 */
export function scheduledLimitG(
  limitG: number,
  schedule: { fullLimitUpToKg: number; limitAtMtowG: number } | undefined,
  massKg: number,
  mtowKg: number,
): number {
  if (schedule === undefined || !(massKg > schedule.fullLimitUpToKg)) return limitG;
  const f = clamp((massKg - schedule.fullLimitUpToKg) / (mtowKg - schedule.fullLimitUpToKg), 0, 1);
  return limitG + (schedule.limitAtMtowG - limitG) * f;
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function wrapPi(a: number): number {
  let w = a % (2 * Math.PI);
  if (w > Math.PI) w -= 2 * Math.PI;
  else if (w <= -Math.PI) w += 2 * Math.PI;
  return w;
}

function approach(current: number, target: number, maxStep: number): number {
  const d = target - current;
  if (d > maxStep) return current + maxStep;
  if (d < -maxStep) return current - maxStep;
  return target;
}

/** Stick shaping: fine control near the centre (ESTIMATE, in place of a stick-force gradient). */
function shape(x: number): number {
  const c = clamp(x, -1, 1);
  return c * (0.35 + 0.65 * Math.abs(c));
}

/** Everything the laws read and write in one step (filled by the flight model; allocated once). */
export interface FcsIo {
  dt: number;
  assisted: boolean;
  /** Weight on any wheel (from the previous step). */
  onGround: boolean;
  gearLever: boolean;
  stickPitch: number;
  stickRoll: number;
  stickYaw: number;
  trimInput: number;
  /** True airspeed (m/s), dynamic pressure (Pa), density, Mach, calibrated airspeed (m/s). */
  v: number;
  qbar: number;
  rho: number;
  mach: number;
  cas: number;
  alpha: number;
  beta: number;
  p: number;
  q: number;
  r: number;
  phi: number;
  theta: number;
  /** True heading, rad. */
  psi: number;
  /** Normal load factor (previous step), g. */
  nz: number;
  /**
   * Load factor normal to the flight path in the plane of symmetry (lift and thrust, previous
   * step), g, and gravity's share along the same direction (1 in wings-level horizontal flight).
   * The flight path turns at (g / V)(nzPath - gravityPath): with the pitch rate equal to that, the
   * angle of attack stands still, at any attitude and angle of attack.
   */
  nzPath: number;
  gravityPath: number;
  mass: number;
  gravity: number;
  ixx: number;
  iyy: number;
  izz: number;
  wingArea: number;
  span: number;
  chord: number;
  /** Lift-curve slope at this Mach (per rad) and pitch stiffness Cm_alpha (per rad, per sin alpha). */
  clAlpha: number;
  cmAlpha: number;
  /** Pitch, roll and yaw damping derivatives (non-dimensional). */
  pitchQ: number;
  rollP: number;
  yawR: number;
  /** Angle of attack at which the lift curve peaks for this configuration and Mach, rad. */
  alphaStall: number;
  /** Lift coefficient at the FCS angle-of-attack limit (or the lift peak), this configuration and Mach. */
  clUsable: number;
  /** Moment per unit control (N m) and the moment from everything else, from the previous step. */
  pitchCtrl: number;
  pitchOther: number;
  rollAil: number;
  rollRud: number;
  yawAil: number;
  yawRud: number;
  rollOther: number;
  yawOther: number;
  /** Surface positions now. */
  elevator: number;
  pitchTrim: number;
  /** Trim rate, full ranges per second. */
  trimRate: number;
  groundSpeed: number;
  /** Height of the lowest wheel above the surface with the gear down near the ground; NaN otherwise. */
  wheelHeight: number;
  tailArm: number;
  /** Outputs. */
  elevatorCmd: number;
  aileronCmd: number;
  rudderCmd: number;
  newPitchTrim: number;
  limiterActive: boolean;
}

export function createFcsIo(): FcsIo {
  return {
    dt: 0,
    assisted: false,
    onGround: false,
    gearLever: false,
    stickPitch: 0,
    stickRoll: 0,
    stickYaw: 0,
    trimInput: 0,
    v: 0,
    qbar: 0,
    rho: 1.225,
    mach: 0,
    cas: 0,
    alpha: 0,
    beta: 0,
    p: 0,
    q: 0,
    r: 0,
    phi: 0,
    theta: 0,
    psi: 0,
    nz: 1,
    nzPath: 1,
    gravityPath: 1,
    mass: 1,
    gravity: 9.80665,
    ixx: 1,
    iyy: 1,
    izz: 1,
    wingArea: 1,
    span: 1,
    chord: 1,
    clAlpha: 1,
    cmAlpha: 0,
    pitchQ: 0,
    rollP: 0,
    yawR: 0,
    alphaStall: 0.5,
    clUsable: 1,
    pitchCtrl: 0,
    pitchOther: 0,
    rollAil: 0,
    rollRud: 0,
    yawAil: 0,
    yawRud: 0,
    rollOther: 0,
    yawOther: 0,
    elevator: 0,
    pitchTrim: 0,
    trimRate: 0,
    groundSpeed: 0,
    wheelHeight: Number.NaN,
    tailArm: 1,
    elevatorCmd: 0,
    aileronCmd: 0,
    rudderCmd: 0,
    newPitchTrim: 0,
    limiterActive: false,
  };
}

export class FighterFcs {
  private readonly c: FighterControlParams;
  private readonly a: AssistedParams;
  /** Positive g limit at this instance's mass (F/A-18E weight schedule), and the negative limit. */
  readonly nzMax: number;
  readonly nzMin: number;
  /** Angle-of-attack authority of the stick, rad. */
  private readonly aLim: number;
  private readonly aMin: number;

  // ---- state ------------------------------------------------------------------------------------
  /** Pitch trim bias of the g command (the trim switch moves it), g. */
  nzTrim = 0;
  /** This step's command was cut by an angle-of-attack bound (not only by the g limits). */
  private aoaLimited = false;
  private integral = 0;
  /** Stick load-factor command after the onset-rate prefilter, g. */
  private nzStick = 1;
  /** 0 on the ground .. 1 fully airborne (0.5 s blend after lift-off). */
  private airborne = 0;
  private groundElevator = 0;
  private groundAileron = 0;
  private groundRudder = 0;
  // Assisted outer loops (the civil law's references).
  private thetaRef = 0;
  private phiRef = 0;
  private psiRef = 0;
  private yawIntegral = 0;
  private alphaPrev = 0;
  private alphaRate = 0;
  private vPrev = 0;
  /** Filtered airspeed rate, m/s^2 (Assisted phugoid damping). */
  private vRate = 0;
  /** Filtered load-factor rate, g/s (lead of the predictive g limiter). */
  private nzPrev = Number.NaN;
  private nzRate = 0;
  // Su-27.
  private yawWashout = 0;
  private trimAtSpawn = 0;

  constructor(control: FighterControlParams, assisted: AssistedParams, massKg: number, mtowKg: number) {
    this.c = control;
    this.a = assisted;
    this.nzMax = scheduledLimitG(control.gLimitPos, control.gSchedule, massKg, mtowKg);
    this.nzMin = control.gLimitNeg;
    this.aLim = control.aoaLimiter.limitDeg * DEG;
    this.aMin = control.aoaMinDeg * DEG;
  }

  /** Clear the law's state (spawn, reset). `nzTrim` keeps a trimmed spawn's load factor exactly. */
  reset(theta: number, psi: number, alpha: number, pitchTrim: number, onGround: boolean, trimmedNz: number): void {
    this.nzTrim = onGround ? 0 : clamp(trimmedNz - 1, -NZ_TRIM_MAX, NZ_TRIM_MAX);
    this.nzStick = 1 + this.nzTrim;
    this.integral = 0;
    this.airborne = onGround ? 0 : 1;
    this.groundElevator = 0;
    this.groundAileron = 0;
    this.groundRudder = 0;
    this.thetaRef = theta;
    this.phiRef = 0;
    this.psiRef = psi;
    this.yawIntegral = 0;
    this.alphaPrev = alpha;
    this.alphaRate = 0;
    this.vPrev = Number.NaN;
    this.vRate = 0;
    this.nzPrev = Number.NaN;
    this.nzRate = 0;
    this.yawWashout = 0;
    this.trimAtSpawn = pitchTrim;
  }

  /** The g and AoA limits the stick is held to (for tests and the HUD). */
  get aoaLimitRad(): number {
    return this.aLim;
  }

  update(io: FcsIo): void {
    const dt = io.dt;
    io.limiterActive = false;
    io.newPitchTrim = io.pitchTrim;
    // Angle-of-attack rate, filtered (lead for the protections).
    const rawRate = wrapPi(io.alpha - this.alphaPrev) / dt;
    this.alphaPrev = io.alpha;
    this.alphaRate += (rawRate - this.alphaRate) * (dt / (0.15 + dt));
    const rawVRate = Number.isFinite(this.vPrev) ? (io.v - this.vPrev) / dt : 0;
    this.vPrev = io.v;
    this.vRate += (rawVRate - this.vRate) * (dt / (0.5 + dt));
    const rawNzRate = Number.isFinite(this.nzPrev) ? (io.nz - this.nzPrev) / dt : 0;
    this.nzPrev = io.nz;
    this.nzRate += (rawNzRate - this.nzRate) * (dt / (0.05 + dt));

    if (io.onGround) {
      this.airborne = 0;
      this.integral = 0;
      this.nzStick = 1;
        if (io.assisted) this.groundAssisted(io);
      else {
        // Direct mode on the wheels: stick to surfaces (TP-1538 / Code One: the FLCS gives direct
        // surface control only with weight on wheels); the trim switch moves the stabilator trim.
        io.newPitchTrim = this.manualTrim(io);
        io.elevatorCmd = clamp(io.stickPitch, -1, 1);
        io.aileronCmd = clamp(io.stickRoll, -1, 1);
        io.rudderCmd = clamp(io.stickYaw, -1, 1);
        this.thetaRef = io.theta;
        this.phiRef = io.phi;
        this.psiRef = io.psi;
      }
      this.groundElevator = io.elevatorCmd;
      this.groundAileron = io.aileronCmd;
      this.groundRudder = io.rudderCmd;
      this.nzTrim = 0;
      return;
    }

    const blend = this.airborne;
    this.airborne = Math.min(1, this.airborne + dt / 0.5);
    if (io.assisted) this.airAssisted(io);
    else if (this.c.law === 'sdu') this.sdu(io);
    else this.fbw(io);
    if (blend < 1) {
      // Lift-off: hand over from the ground law to the flight law over half a second.
      this.integral = 0;
      io.elevatorCmd = (1 - blend) * (io.assisted ? this.groundElevator : clamp(io.stickPitch, -1, 1)) + blend * io.elevatorCmd;
      io.aileronCmd = (1 - blend) * (io.assisted ? this.groundAileron : clamp(io.stickRoll, -1, 1)) + blend * io.aileronCmd;
      io.rudderCmd = (1 - blend) * (io.assisted ? this.groundRudder : clamp(io.stickYaw, -1, 1)) + blend * io.rudderCmd;
    }
  }

  // ===============================================================================================
  // Shared pieces
  // ===============================================================================================

  /** Stabilator trim moved by the trim switch at the aircraft's trim rate (direct and mechanical laws). */
  private manualTrim(io: FcsIo): number {
    return clamp(io.pitchTrim + clamp(io.trimInput, -1, 1) * io.trimRate * io.dt, -1, 1);
  }

  /**
   * Pitch rate that rolling and yawing with sideslip take out of the angle of attack: with
   * sideslip, alpha-dot = q - (p cos(alpha) + r sin(alpha)) tan(beta) - (flight-path turn rate),
   * so a fast roll with a little sideslip drives the angle of attack (and the load factor) away
   * unless the pitch command includes it.
   */
  private sideslipCoupling(io: FcsIo): number {
    const b = clamp(io.beta, -0.5, 0.5);
    return (io.p * Math.cos(io.alpha) + io.r * Math.sin(io.alpha)) * Math.tan(b);
  }

  /** Load factor per radian of AoA (g/rad), floored so the gains stay finite at low speed. */
  private na(io: FcsIo): number {
    return (io.qbar * io.wingArea * io.clAlpha) / (io.mass * io.gravity);
  }

  /**
   * Loop bandwidths fall at low dynamic pressure, where the surfaces need large deflections and
   * their rate limit would otherwise drive a limit cycle (ESTIMATE: full at 15 kPa, half below 7.5 kPa).
   */
  private gainSchedule(io: FcsIo): number {
    return clamp(io.qbar / 15000, 0.5, 1);
  }

  /** Stabilator total that gives the pitch acceleration wq (qc - q) (pitch-rate NDI), with auto-trim. */
  private pitchInner(io: FcsIo, qc: number): void {
    const ctrl = io.pitchCtrl;
    if (!(ctrl > 1e-3 * io.iyy)) {
      io.elevatorCmd = clamp(io.stickPitch, -1, 1);
      return;
    }
    const wq = this.c.gains.wq * this.gainSchedule(io);
    const total = (io.iyy * wq * (qc - io.q) - io.pitchOther) / ctrl;
    let cmd = clamp(total, -1, 1) - io.pitchTrim;
    cmd = clamp(cmd, -1, 1);
    io.elevatorCmd = cmd;
    // Auto-trim: the stabilator trim slowly takes over the steady part of the command.
    io.newPitchTrim = clamp(io.pitchTrim + clamp(0.5 * cmd, -1, 1) * io.trimRate * io.dt, -1, 1);
  }

  /** Aileron and rudder that give the roll and yaw accelerations (NDI of both moments together). */
  private lateralInner(io: FcsIo, pc: number, rc: number): void {
    const g = this.c.gains;
    const l = io.ixx * g.wp * (pc - io.p) - io.rollOther;
    const n = io.izz * g.wr * (rc - io.r) - io.yawOther;
    const det = io.rollAil * io.yawRud - io.rollRud * io.yawAil;
    if (!(Math.abs(det) > 1e-6 * io.ixx * io.izz)) {
      io.aileronCmd = clamp(io.stickRoll, -1, 1);
      io.rudderCmd = clamp(io.stickYaw, -1, 1);
      return;
    }
    io.aileronCmd = clamp((l * io.yawRud - io.rollRud * n) / det, -1, 1);
    io.rudderCmd = clamp((io.rollAil * n - io.yawAil * l) / det, -1, 1);
  }

  /**
   * Roll-rate limit against inertial (roll) coupling: rolling about the flight path at an angle of
   * attack needs a body yaw rate p tan(alpha), and the product of the two pitches the aircraft
   * with (Izz - Ixx) p r. The roll rate is held to what leaves half the stabilator's authority
   * for the pitch axis (the real laws reduce the roll-rate command with g and angle of attack).
   */
  private couplingRollLimit(io: FcsIo): number {
    const coupling = Math.abs((io.izz - io.ixx) * Math.sin(io.alpha) * Math.cos(io.alpha));
    if (!(coupling > 1e-9) || !(io.pitchCtrl > 0)) return Infinity;
    return Math.max(Math.sqrt((0.5 * io.pitchCtrl) / coupling), 0.5);
  }

  /** Commanded body yaw rate for a stability-axis roll rate, coordination and a sideslip demand. */
  private yawDemand(io: FcsIo, pStab: number, betaCmd: number, betaGain: number): number {
    const vRef = io.v > 30 ? io.v : 30;
    const rTurn = (io.gravity / vRef) * Math.sin(io.phi) * Math.cos(io.theta);
    return pStab * Math.sin(io.alpha) + rTurn + betaGain * (io.beta - betaCmd);
  }

  /**
   * Predictive g limit: 0 when the load factor NZ_LEAD_S ahead lies inside the limits, otherwise the
   * (negative above the positive limit, positive below the negative one) error that brings it back.
   * It acts only while the pilot's demand `demandNz` is within 1 g of that limit: below that the
   * loop's own overshoot cannot reach the limit.
   */
  private limitGuard(io: FcsIo, demandNz: number): number {
    const ahead = io.nz + NZ_LEAD_S * this.nzRate;
    if (demandNz > this.nzMax - 1 && ahead > this.nzMax && this.nzRate > 0) {
      io.limiterActive = true;
      return this.nzMax - ahead;
    }
    if (demandNz < this.nzMin + 1 && ahead < this.nzMin && this.nzRate < 0) {
      io.limiterActive = true;
      return this.nzMin - ahead;
    }
    return 0;
  }

  /** The g and AoA bounds of this aircraft as load-factor limits at the present flight condition. */
  private limitNz(io: FcsIo, nzc: number, na: number, aHi: number): number {
    let n = clamp(nzc, this.nzMin, this.nzMax);
    // AoA limits expressed as the load factor at which alpha would sit on them (with a little lead).
    const aLead = io.alpha + 0.4 * this.alphaRate;
    const nHi = io.nz + na * (aHi - aLead);
    const nLo = io.nz + na * (this.aMin - aLead);
    if (n > nHi) {
      n = nHi;
      io.limiterActive = true;
      this.aoaLimited = true;
    } else if (n < nLo) {
      n = nLo;
      io.limiterActive = true;
      this.aoaLimited = true;
    }
    if (nzc > this.nzMax || nzc < this.nzMin) io.limiterActive = true;
    return n;
  }

  // ===============================================================================================
  // Realistic: fly-by-wire
  // ===============================================================================================

  private fbw(io: FcsIo): void {
    const c = this.c;
    this.aoaLimited = false;
    const g = io.gravity;
    const vRef = io.v > 30 ? io.v : 30;
    const aDeg = io.alpha / DEG;
    const na = Math.max(this.na(io), 0.5);
    const za = Math.max((na * g) / vRef, 0.2);

    // Trim switch: biases the centred-stick load factor (F-16 pitch trim), 0.5 g/s.
    this.nzTrim = clamp(this.nzTrim + clamp(io.trimInput, -1, 1) * 0.5 * io.dt, -NZ_TRIM_MAX, NZ_TRIM_MAX);

    const ss = shape(io.stickPitch);
    const stickNz = 1 + this.nzTrim + (ss >= 0 ? ss * (this.nzMax - 1 - this.nzTrim) : -ss * (this.nzMin - 1 - this.nzTrim));
    // Command prefilter: g onset limited to 12 g/s (ESTIMATE; F-16 onset rates are of that order).
    this.nzStick = approach(this.nzStick, stickNz, 12 * io.dt);
    let nzc = this.nzStick;
    // 1-g angle of attack at this dynamic pressure, and the AoA command for the low-speed regime.
    const a1g = io.alpha + (1 - io.nz) / na;
    const aHi = c.aoaLimiter.limitDeg * DEG;
    // The AoA command stays inside the g limits too (gear down at speed is still AoA command).
    const acLo = Math.max(this.aMin, a1g + (this.nzMin - 1) / na);
    const acHi = Math.min(aHi, a1g + (this.nzMax - 1) / na);
    const ac = clamp(a1g + this.nzTrim / na + (ss >= 0 ? ss * (aHi - a1g) : ss * (a1g - this.aMin)), acLo, Math.max(acLo, acHi));

    // Blend: g command at speed, AoA command when slow (and with the gear down, except the F-16).
    let w = 1;
    if (c.blend !== null) {
      w = clamp((io.qbar - c.blend.qLoPa) / (c.blend.qHiPa - c.blend.qLoPa), 0, 1);
      if (io.gearLever) w = 0;
    }

    if (c.aoaLimiter.kind === 'tp1538') {
      // NASA TP-1538 App. A: commanded g reduced 0.322 g/deg above 15 deg and a further 1.0 g/deg above 20.4 deg.
      // With a lead on the angle of attack (ESTIMATE) so the limit is not overshot at low speed.
      const aLeadDeg = aDeg + (0.4 * this.alphaRate) / DEG;
      const cut = 0.322 * Math.max(0, aLeadDeg - 15) + Math.max(0, aLeadDeg - 20.4);
      if (cut > 0 && ss > 0) {
        io.limiterActive = true;
        this.aoaLimited = true;
      }
      nzc -= cut;
      if (nzc >= this.nzMax - 1e-9 && ss > 0.99) io.limiterActive = true;
      // A backstop 2 deg above the limit (ESTIMATE) keeps a fast pull at low speed from running far
      // past it while the cut builds up. In 1-g flight the cut alone sets about 25 deg; at low g (the
      // top of a zoom) it lets the AoA reach about 26 deg, as the TP-1538 limiter does.
      nzc = this.limitNz(io, nzc, na, aHi + 2 * DEG);
    } else {
      nzc = this.limitNz(io, nzc, na, aHi);
    }
    if (ac > aHi - 1e-9 && ss > 0) io.limiterActive = true;

    // Outer loop. The pitch rate at which the flight path turns ((g/V)(nzPath - gravityPath)),
    // plus the part of the body rates that sideslip turns into angle of attack, makes the angle of
    // attack, and with it the load factor, a pure integrator of the rest of the command; a proportional gain wn/na then gives a first-order
    // response of bandwidth wn to the g (or AoA) error, and a slow integral takes out what the
    // inner loop leaves.
    let e = w * (nzc - io.nz) + (1 - w) * na * (ac - io.alpha);
    // Predictive g limiter: the load factor NZ_LEAD_S ahead at the present onset rate is kept inside
    // the limits, so the loop's lag (and lift that comes back past the lift peak) does not carry
    // the aircraft through them.
    const guard = this.limitGuard(io, w * this.nzStick + (1 - w) * (1 + na * (ac - a1g)));
    if (guard < 0) e = Math.min(e, guard);
    else if (guard > 0) e = Math.max(e, guard);
    const qMax = c.maxPitchRateDegS * DEG;
    const qTurn = (g / vRef) * (io.nzPath - io.gravityPath) + this.sideslipCoupling(io);
    const k = (c.gains.wn * this.gainSchedule(io)) / na;
    // Holding a load factor while the speed changes needs the angle of attack to change with the
    // dynamic pressure (n ~ V^2 alpha): without this the g loop lags a bleeding pull by about
    // (2 n Vdot / V) / wn, a few tenths of a g. (Not on an AoA bound: there the AoA is what is held.)
    const qSpeed = this.aoaLimited ? 0 : w * ((-2 * this.vRate) / vRef) * (io.nz / na);
    let qc = qTurn + qSpeed + k * (e + za * this.integral);
    const saturated = (io.elevator + io.pitchTrim >= 0.999 && e > 0) || (io.elevator + io.pitchTrim <= -0.999 && e < 0);
    if (this.aoaLimited) {
      // On the AoA limit the limit sets the command: the integral (which would hold the aircraft
      // past it) bleeds off with a 0.5 s time constant instead of integrating. (On the g limit it
      // keeps integrating: it takes out the steady error there.)
      this.integral -= this.integral * Math.min(1, 2 * io.dt);
    } else if (guard !== 0) {
      // Held off a limit by the prediction: the integral must not wind up against it.
      if (this.integral * guard < 0) this.integral -= this.integral * Math.min(1, 4 * io.dt);
    } else if (!saturated && Math.abs(qc) < qMax && Math.abs(e) < 0.5) {
      this.integral = clamp(this.integral + 1.5 * e * io.dt, -1, 1);
    }
    qc = clamp(qc, -qMax, qMax);
    this.pitchInner(io, qc);

    this.fbwLateral(io, aDeg);
    this.followReferences(io);
  }

  private fbwLateral(io: FcsIo, aDeg: number): void {
    const c = this.c;
    let pMax = c.rollRateDegS * DEG;
    pMax *= clamp(io.qbar / 8000, 0.3, 1);
    const f = c.rollFade;
    if (aDeg > f.startDeg) pMax *= Math.max(f.endFraction, 1 - ((1 - f.endFraction) * (aDeg - f.startDeg)) / (f.endDeg - f.startDeg));
    if (io.gearLever) pMax *= 0.5;
    pMax = Math.min(pMax, this.couplingRollLimit(io));
    const pc = shape(io.stickRoll) * pMax;
    let rudderFade = 1;
    if (c.rudderFade !== null) rudderFade = clamp((c.rudderFade.endDeg - aDeg) / (c.rudderFade.endDeg - c.rudderFade.startDeg), 0, 1);
    const bMax = Math.min(10 * DEG, (10 * DEG * 8000) / Math.max(io.qbar, 1));
    const betaCmd = -shape(io.stickYaw) * bMax * rudderFade;
    const rc = this.yawDemand(io, pc, betaCmd, c.gains.kb * rudderFade);
    this.lateralInner(io, pc * Math.cos(io.alpha), rc);
  }

  /** Keep the Assisted references on the aircraft so a mode switch is smooth. */
  private followReferences(io: FcsIo): void {
    this.thetaRef = io.theta;
    this.phiRef = io.phi;
  }

  // ===============================================================================================
  // Realistic: Su-27 SDU
  // ===============================================================================================

  private sdu(io: FcsIo): void {
    const sdu = this.c.sdu;
    if (sdu === undefined) {
      this.fbw(io);
      return;
    }
    const g = io.gravity;
    const vRef = io.v > 30 ? io.v : 30;
    const aDeg = io.alpha / DEG;
    const na = Math.max(this.na(io), 0.5);
    const za = (na * g) / vRef;
    // Short-period derivatives of the model at this condition (per unit stabilator total).
    const md = io.pitchCtrl / io.iyy;
    const mq = (0.25 * io.rho * io.v * io.wingArea * io.chord * io.chord * io.pitchQ) / io.iyy;
    const w = sdu.shortPeriodOmega;
    const z = sdu.shortPeriodDamping;
    const flight = !io.gearLever;

    if (!(md > 1e-3)) {
      io.elevatorCmd = clamp(io.stickPitch, -1, 1);
    } else {
      const a1g = io.alpha + (1 - io.nz) / na;
      if (flight) this.nzTrim = clamp(this.nzTrim + clamp(io.trimInput, -1, 1) * 0.5 * io.dt, -NZ_TRIM_MAX, NZ_TRIM_MAX);
      else this.nzTrim = 0;
      // Limiting system, g: the stick's travel is held to the deflection that demands the g limit.
      const gStop = (this.nzMax - 1 - this.nzTrim) / sdu.stickG;
      const negStop = (1 + this.nzTrim - this.nzMin) / sdu.stickG;
      let s = clamp(io.stickPitch, -1, 1);
      if (s > gStop) {
        s = Math.max(gStop, 0);
        io.limiterActive = true;
      }
      if (s < -negStop) s = -negStop;
      let total: number;
      if (flight) {
        // FLIGHT: the stick commands an AoA (g) increment through pitch-rate and AoA feedback whose
        // gains place the short period at (shortPeriodOmega, shortPeriodDamping) at every flight
        // condition; the steady moment of the airframe is balanced from the measured moment. The
        // trim switch biases the stick-free load factor, as on the FBW types (0.5 g/s). A slow
        // integral of the load-factor error (as on the FBW types) takes out what the pitch-rate
        // reference leaves (Earth curvature, gravity falling with height).
        // The stick stop alone lets the short-period overshoot carry the load factor a few tenths of
        // a g past the limit; the same prediction as on the FBW types holds the command back.
        const guard = this.limitGuard(io, 1 + s * sdu.stickG + this.nzTrim);
        const dn = s * sdu.stickG + this.nzTrim + guard;
        let qSteady = (g / vRef) * (dn + 1 - io.gravityPath) + this.sideslipCoupling(io);
        let alphaTarget = a1g + (dn + this.integral) / na;
        // Limiting system, AoA: the target is held to the limit (with a lead on the AoA rate), and
        // the pitch rate to the one that keeps the angle of attack where it is.
        const aCap = this.aLim - 0.4 * Math.max(0, this.alphaRate);
        let limited = false;
        if (alphaTarget > aCap) {
          alphaTarget = aCap;
          limited = true;
        } else if (alphaTarget < this.aMin) {
          alphaTarget = this.aMin;
          limited = true;
        }
        if (limited) {
          qSteady = (g / vRef) * (io.nzPath - io.gravityPath) + this.sideslipCoupling(io);
          io.limiterActive = true;
          this.integral -= this.integral * Math.min(1, 2 * io.dt);
        } else if (guard !== 0) {
          if (this.integral * guard < 0) this.integral -= this.integral * Math.min(1, 4 * io.dt);
        } else {
          const e = 1 + dn - io.nz;
          const saturated = (io.elevator + io.pitchTrim >= 0.999 && e > 0) || (io.elevator + io.pitchTrim <= -0.999 && e < 0);
          if (!saturated && Math.abs(e) < 1) this.integral = clamp(this.integral + 0.6 * e * io.dt, -1, 1);
        }
        const kq = 2 * z * w - za;
        const ka = w * w - za * kq;
        total = (-io.pitchOther - io.iyy * (kq * (io.q - qSteady) + ka * (io.alpha - alphaTarget))) / io.pitchCtrl;
      } else {
        // TAKEOFF-LANDING: stick + pitch-rate feedback only; the stick gearing falls with dynamic
        // pressure; the AoA pushback of the limiting system from 3 deg below the limit
        // (0.08 per deg, ESTIMATE).
        const kq = (2 * z * w - za + mq) / md;
        const dStick = clamp(15000 / Math.max(io.qbar, 1), 0.25, 1);
        const pushback = 0.08 * Math.max(0, aDeg - (this.aLim / DEG - 3));
        if (pushback > 0) io.limiterActive = true;
        total = io.pitchTrim + s * dStick - kq * io.q - pushback;
        io.newPitchTrim = this.manualTrim(io);
      }
      io.elevatorCmd = clamp(clamp(total, -1, 1) - io.pitchTrim, -1, 1);
      if (flight) {
        // Airspeed trimming law: the stabilator trim takes over the steady command, within 5 deg of
        // stabilator of the trim at spawn.
        const range = 5 / 25;
        io.newPitchTrim = clamp(io.pitchTrim + clamp(0.5 * io.elevatorCmd, -1, 1) * io.trimRate * io.dt, this.trimAtSpawn - range, this.trimAtSpawn + range);
      }
    }

    // Roll: mechanical flaperons + differential stabilator with a roll damper; authority limited
    // above rollAuthorityQPa (hydraulic power): the roll rate peaks at medium speed.
    const authority = Math.min(1, sdu.rollAuthorityQPa / Math.max(io.qbar, 1));
    const lda = io.rollAil / io.ixx;
    const lp = (0.25 * io.rho * io.v * io.wingArea * io.span * io.span * io.rollP) / io.ixx;
    const kp = lda > 1e-6 ? Math.max(0, (1 / sdu.rollDamperTauS + lp) / lda) : 0;
    const lateral = clamp((sdu.lateralLimitDeg - aDeg) / 5, 0, 1);
    let ail = clamp(io.stickRoll * lateral, -1, 1) - kp * io.p;
    ail = clamp(ail, -authority, authority);
    io.aileronCmd = ail;
    // Yaw: rudders with a yaw damper (washed-out yaw rate) and roll-yaw crossfeed; half pedal
    // travel above 600 km/h with the gear up.
    this.yawWashout += (io.r - this.yawWashout) * (io.dt / (1 + io.dt));
    const rWash = io.r - this.yawWashout;
    const ndr = io.yawRud / io.izz;
    const nr = (0.25 * io.rho * io.v * io.wingArea * io.span * io.span * io.yawR) / io.izz;
    const kr = ndr > 1e-6 ? Math.max(0, (2 * 0.6 * sdu.yawDamperOmega + nr) / ndr) : 0;
    const pedal = !io.gearLever && io.cas > sdu.pedalHalfAboveKmh * KMH ? 0.5 : 1;
    io.rudderCmd = clamp(pedal * clamp(io.stickYaw, -1, 1) - kr * rWash + ail * Math.sin(io.alpha), -1, 1);
    this.followReferences(io);
  }

  // ===============================================================================================
  // Assisted (all five)
  // ===============================================================================================

  private airAssisted(io: FcsIo): void {
    const a = this.a;
    const g = io.gravity;
    const vRef = io.v > 20 ? io.v : 20;
    const na = Math.max(this.na(io), 0.5);
    const maxG = Math.min(a.maxG, this.nzMax);
    const minG = Math.max(a.minG, this.nzMin);
    const cosPhi = Math.cos(io.phi);
    const sinPhi = Math.sin(io.phi);

    // ---- pitch: attitude hold, stick = pitch-rate demand (the civil law's outer loop) ------------
    const stick = clamp(io.stickPitch, -1, 1);
    const rateLimit = a.pitchRateDegS * DEG;
    const upRate = Math.min(rateLimit, ((maxG - 1) * g) / vRef);
    const downRate = Math.min(rateLimit, ((1 - minG) * g) / vRef);
    let qCmd = stick >= 0 ? stick * upRate : stick * downRate;
    let upper = a.pitchUpLimitDeg * DEG;
    const lower = -a.pitchDownLimitDeg * DEG;
    const lead = 6 * DEG;
    // Tail clearance close to the ground with the gear down.
    if (Number.isFinite(io.wheelHeight) && io.wheelHeight < io.tailArm) {
      upper = Math.min(upper, a.groundPitchLimitDeg * DEG + (0.8 * io.wheelHeight) / io.tailArm);
    }
    // Angle-of-attack protection: below both the FCS limit and the lift peak, with a margin.
    const alphaLimit = Math.min(this.aLim, io.alphaStall) - a.alphaMarginDeg * DEG;
    const climbAngle = io.theta - io.alpha;
    // Flying on the AoA limit is a constant-alpha phugoid, barely damped: some of the limit is
    // given back while the flight path points up or the speed is falling.
    const room = alphaLimit - io.alpha - 0.3 * Math.max(0, this.alphaRate) - 0.3 * Math.max(0, climbAngle) - clamp(-this.vRate / g, 0, 0.06);
    upper = Math.min(upper, io.theta + room);
    // Energy: a fighter zooms far on its pitch limit. The climb angle is held to what the speed
    // above the 1-g speed at the protection can pay for while the nose is lowered again at zero g
    // (speed lost in the push-over ~ V gamma^2 / 2), so the zoom ends above that speed.
    const clProtect = Math.min(io.clUsable, io.clAlpha * Math.max(alphaLimit, 0.05));
    const v1g = Math.sqrt((2 * io.mass * g) / (io.rho * io.wingArea * Math.max(clProtect, 0.1)));
    const gammaMax = Math.sqrt(2 * Math.max(0, 1 - (1.25 * v1g) / Math.max(io.v, 1)));
    upper = Math.min(upper, io.alpha + gammaMax);
    if (qCmd > 0) qCmd = Math.min(qCmd, Math.max(0, 1.5 * (upper - this.thetaRef)));
    else if (qCmd < 0) qCmd = Math.max(qCmd, Math.min(0, 1.5 * (lower - this.thetaRef)));
    this.thetaRef += qCmd * io.dt;
    this.thetaRef = clamp(this.thetaRef, io.theta - lead, io.theta + lead);
    if (this.thetaRef < lower) {
      this.thetaRef = lower;
      if (qCmd < 0) qCmd = 0;
    }
    if (this.thetaRef > upper) {
      this.thetaRef = upper;
      if (qCmd > 0) qCmd = 0;
    }
    const thetaDotCmd = qCmd + a.pitchOmega * (this.thetaRef - io.theta);
    // Body pitch rate for that attitude rate plus the turn (coordinated, level).
    const cosB = cosPhi > 0.3 ? cosPhi : 0.3;
    let qc = thetaDotCmd * cosPhi + ((g / vRef) * sinPhi * sinPhi) / cosB;
    // The same g and AoA limits as the Realistic law.
    const cosBank = Math.cos(io.theta) * cosPhi;
    let n = cosBank + (vRef * qc) / g;
    const nLim = clamp(n, minG, maxG);
    if (nLim !== n) io.limiterActive = true;
    n = nLim;
    const aLead = io.alpha + 0.4 * this.alphaRate;
    const nHi = io.nz + na * (alphaLimit + a.alphaMarginDeg * DEG * 0.5 - aLead);
    if (n > nHi) {
      n = nHi;
      io.limiterActive = true;
    }
    qc = (g / vRef) * (n - cosBank);
    this.pitchInner(io, qc);

    // ---- roll: bank-angle command, wings level on release ------------------------------------------
    const bankLimit = a.bankLimitDeg * DEG;
    const bankTarget = clamp(io.stickRoll, -1, 1) * bankLimit;
    this.phiRef = approach(this.phiRef, bankTarget, a.bankRateDegS * DEG * io.dt);
    this.phiRef = clamp(this.phiRef, -bankLimit, bankLimit);
    const bankError = wrapPi(this.phiRef - io.phi);
    const pLimit = Math.max(1.2, (this.c.rollRateDegS * DEG) / 3);
    const pc = clamp(a.rollOmega * bankError, -pLimit, pLimit);
    const pedal = clamp(io.stickYaw, -1, 1);
    const betaCmd = -pedal * a.sideslipDeg * DEG;
    const rc = this.yawDemand(io, pc, betaCmd, this.c.gains.kb);
    this.lateralInner(io, pc * Math.cos(io.alpha), rc);
    this.psiRef = io.psi;
  }

  /** Assisted on the wheels: direct surfaces, a rotation law that respects the tail clearance, heading hold. */
  private groundAssisted(io: FcsIo): void {
    const a = this.a;
    const stick = clamp(io.stickPitch, -1, 1);
    const stallQ = (io.mass * io.gravity) / (io.wingArea * 1.2);
    const rotating = stick >= 0.05 && io.qbar > 0.4 * stallQ;
    if (rotating && io.pitchCtrl > 1e-3 * io.iyy) {
      // Rotate at up to GROUND_ROTATION_DEG_S towards the ground pitch limit (tail clearance).
      const upper = a.groundPitchLimitDeg * DEG;
      if (this.thetaRef < io.theta - 0.05) this.thetaRef = io.theta;
      this.thetaRef = Math.min(upper, this.thetaRef + stick * GROUND_ROTATION_DEG_S * DEG * io.dt);
      const qc = clamp(2 * (this.thetaRef - io.theta) + stick * GROUND_ROTATION_DEG_S * DEG, -10 * DEG, 10 * DEG);
      const wq = this.c.gains.wq;
      const total = (io.iyy * wq * (qc - io.q) - io.pitchOther) / io.pitchCtrl;
      io.elevatorCmd = clamp(clamp(total, -1, 1) - io.pitchTrim, -1, 1);
    } else {
      this.thetaRef = io.theta;
      io.elevatorCmd = stick;
    }
    io.aileronCmd = clamp(io.stickRoll, -1, 1);
    // Yaw: steer with the pedals; centred, hold the heading (the civil assisted ground law).
    const pedal = clamp(io.stickYaw, -1, 1);
    const yawPower = io.yawRud / io.izz;
    const wy = 0.7;
    const kPsi = Math.min((wy * wy) / Math.max(yawPower, 1e-6), 4);
    const kR = Math.min((1.4 * wy) / Math.max(yawPower, 1e-6), 3);
    if (Math.abs(pedal) > 0.02 || io.groundSpeed < 1) {
      this.psiRef = io.psi;
      this.yawIntegral = 0;
      io.rudderCmd = clamp(pedal - 0.3 * kR * io.r, -1, 1);
    } else {
      // Heading hold on the runway; the integral takes out a steady yawing moment.
      const headingError = wrapPi(this.psiRef - io.psi);
      this.yawIntegral = clamp(this.yawIntegral + 0.5 * kPsi * headingError * io.dt, -0.4, 0.4);
      io.rudderCmd = clamp(clamp(kPsi * headingError, -0.6, 0.6) + this.yawIntegral - kR * io.r, -1, 1);
    }
  }
}
