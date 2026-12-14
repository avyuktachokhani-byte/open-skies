import { WGS84_A, WGS84_E2 } from '@/lib/geo/wgs84';
import type { AircraftId } from '@/sim/types';
import { type PlayerState, STATE_HZ } from '@/shared/protocol';

/**
 * Turns the 15 Hz, jittery, lossy stream of a remote player's states into a smooth pose for
 * every rendered frame.
 *
 * Each state carries the sender's own simulation timestamp, so the spacing of the samples is
 * exact however the network delays them. The buffer plays that timeline back a little in the
 * past (the interpolation delay: two packet intervals plus margins for measured jitter and
 * loss), so that it almost always has a sample on both sides of the playback time:
 *
 *  - position: cubic Hermite between the two samples using their velocities, so the path and
 *    its first derivative are continuous across samples;
 *  - attitude: cubic Hermite along the shortest arc (359° → 1° turns 2°, not 358°), with angular
 *    rates taken from the samples;
 *  - when the next sample is late: extrapolation from the last sample (velocity plus measured
 *    acceleration) for at most 250 ms, then the pose holds still;
 *  - teleports (respawn, "fly to") are detected and shown as a jump, never as a streak.
 *
 * The mapping between the sender's timeline and the local clock is tracked with an α-β filter
 * (offset and drift, so a sender whose simulation runs slow is followed without lag), and the
 * playback position follows its target through critically damped second-order filters: neither
 * a new delay estimate nor a clock correction can produce a step in position or velocity.
 *
 * Pure: no timers, no clock access. The caller passes receive and render times from one
 * monotonic clock (e.g. performance.now()).
 */

export type PoseMode = 'interpolated' | 'extrapolated' | 'held';

export interface RemotePose {
  lat: number;
  lon: number;
  alt: number;
  heading: number;
  pitch: number;
  roll: number;
  vn: number;
  ve: number;
  vd: number;
  gear: number;
  flaps: number;
  throttle: number;
  onGround: boolean;
  aircraft: AircraftId;
  /** The moment on the sender's timeline this pose shows, ms. */
  t: number;
  /** `held` when there is nothing to interpolate or extrapolate with: the pose is frozen. */
  mode: PoseMode;
}

export interface SnapshotBufferOptions {
  /** Expected time between states, ms. The real interval is measured; this seeds it. */
  nominalIntervalMs?: number;
  /** Bounds of the interpolation delay, ms. */
  minDelayMs?: number;
  maxDelayMs?: number;
  /** How far past the newest sample the pose may be extrapolated, ms. */
  maxExtrapolationMs?: number;
}

interface Sample {
  t: number;
  lat: number;
  lon: number;
  alt: number;
  heading: number;
  pitch: number;
  roll: number;
  vn: number;
  ve: number;
  vd: number;
  /** Angular rates at the sample, degrees per ms, from the preceding sample. */
  headingRate: number;
  pitchRate: number;
  rollRate: number;
  gear: number;
  flaps: number;
  throttle: number;
  onGround: boolean;
  aircraft: AircraftId;
  /** The aircraft was moved here discontinuously: do not interpolate from the sample before. */
  jump: boolean;
}

interface Track {
  samples: Sample[];
  /** Estimated (receive time − sender timestamp) at `clockAt`, and its change per ms. */
  offset: number;
  drift: number;
  clockAt: number;
  /** Consecutive states that disagreed with the clock model by more than RESYNC_MS. */
  outliers: number;
  /** Measured time between states on the sender's timeline, ms. */
  interval: number;
  /** Consecutive gaps much longer than `interval` (a lower send rate, not loss, if it persists). */
  longGaps: number;
  /** Mean absolute deviation of arrival times from the clock model, ms. */
  jitter: number;
  /** Fraction of states that did not arrive. */
  loss: number;
  delayTarget: number;
  /** Smoothed interpolation delay and its rate of change. */
  delay: number;
  delayRate: number;
  /** Playback position on the sender's timeline and its rate (1 = real time). */
  playT: number;
  playRate: number;
  playing: boolean;
  lastSampleAt: number;
}

const CLOCK_ALPHA = 0.04;
const CLOCK_BETA = 0.0008;
/** A state this far off the clock model is a discontinuity (pause, tab switch), not jitter. */
const RESYNC_MS = 400;
const RESYNC_AFTER = 3;
/** A timestamp this far behind the newest means the sender's clock restarted. */
const RESTART_MS = 1000;
/** Natural frequencies of the playback followers, rad/ms. */
const PLAY_OMEGA = 0.002;
const DELAY_OMEGA = 0.0007;
/** Longest integration step of the followers, ms. */
const MAX_STEP_MS = 20;
/** Segments longer than this are not interpolated (the aircraft could have done anything). */
const MAX_SEGMENT_MS = 1500;
const MAX_EXTRAPOLATION_ACCEL = 25;
const CAPACITY = 64;
/** History kept behind the playback position, ms. */
const KEEP_BEHIND_MS = 1000;
const DEG_TO_RAD = Math.PI / 180;

/** Signed smallest rotation from `from` to `to`, degrees, in (−180, 180]. */
export function shortestArc(from: number, to: number): number {
  let delta = (to - from) % 360;
  if (delta > 180) {
    delta -= 360;
  } else if (delta <= -180) {
    delta += 360;
  }
  return delta;
}

function wrap360(angle: number): number {
  const wrapped = angle % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

function wrap180(angle: number): number {
  const wrapped = wrap360(angle + 180) - 180;
  return wrapped === -180 ? 180 : wrapped;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Metres per degree of latitude and of longitude at a geodetic point. */
function metresPerDegree(latDeg: number, alt: number, out: { north: number; east: number }): void {
  const sin = Math.sin(latDeg * DEG_TO_RAD);
  const w2 = 1 - WGS84_E2 * sin * sin;
  const w = Math.sqrt(w2);
  const meridional = (WGS84_A * (1 - WGS84_E2)) / (w2 * w);
  const primeVertical = WGS84_A / w;
  out.north = (meridional + alt) * DEG_TO_RAD;
  // Near a pole a metre east is an unbounded longitude change; the floor keeps the maths finite.
  out.east = Math.max((primeVertical + alt) * Math.cos(latDeg * DEG_TO_RAD), 1) * DEG_TO_RAD;
}

/** Cubic Hermite from 0 to `delta` with end slopes m0, m1 (all per unit u). */
function hermite(u: number, delta: number, m0: number, m1: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * delta + (u3 - u2) * m1;
}

const scaleA = { north: 0, east: 0 };
const scaleB = { north: 0, east: 0 };

export class SnapshotBuffer {
  private readonly tracks = new Map<string, Track>();
  private readonly nominalInterval: number;
  private readonly minDelay: number;
  private readonly maxDelay: number;
  private readonly maxExtrapolation: number;

  constructor(options: SnapshotBufferOptions = {}) {
    this.nominalInterval = options.nominalIntervalMs ?? 1000 / STATE_HZ;
    this.minDelay = options.minDelayMs ?? 100;
    this.maxDelay = options.maxDelayMs ?? 600;
    this.maxExtrapolation = options.maxExtrapolationMs ?? 250;
  }

  /** Players with at least one state. */
  ids(): string[] {
    return [...this.tracks.keys()];
  }

  has(id: string): boolean {
    return this.tracks.has(id);
  }

  remove(id: string): void {
    this.tracks.delete(id);
  }

  clear(): void {
    this.tracks.clear();
  }

  /** Current interpolation delay for a player, ms (0 when unknown). */
  delayMs(id: string): number {
    return this.tracks.get(id)?.delay ?? 0;
  }

  /** Network statistics measured for a player, or null when unknown. */
  stats(id: string): { intervalMs: number; jitterMs: number; loss: number; delayMs: number } | null {
    const track = this.tracks.get(id);
    return track
      ? { intervalMs: track.interval, jitterMs: track.jitter, loss: track.loss, delayMs: track.delay }
      : null;
  }

  /**
   * Adds a state received at local time `receivedAt` (ms, monotonic). States that are not newer
   * than the newest one of that player are ignored.
   */
  push(id: string, state: PlayerState, receivedAt: number): void {
    let track = this.tracks.get(id);
    if (track && track.samples.length > 0) {
      const newest = track.samples[track.samples.length - 1];
      if (state.t <= newest.t) {
        if (newest.t - state.t < RESTART_MS) {
          return;
        }
        // The sender's timeline restarted: nothing buffered relates to the new one.
        track = undefined;
      }
    }
    const raw = receivedAt - state.t;
    if (!track) {
      track = {
        samples: [],
        offset: raw,
        drift: 0,
        clockAt: receivedAt,
        outliers: 0,
        interval: this.nominalInterval,
        longGaps: 0,
        jitter: 0,
        loss: 0.05,
        delayTarget: 0,
        delay: 0,
        delayRate: 0,
        playT: 0,
        playRate: 1,
        playing: false,
        lastSampleAt: 0,
      };
      this.tracks.set(id, track);
    }

    const previous = track.samples.length > 0 ? track.samples[track.samples.length - 1] : null;
    const sample: Sample = {
      t: state.t,
      lat: state.lat,
      lon: state.lon,
      alt: state.alt,
      heading: state.heading,
      pitch: state.pitch,
      roll: state.roll,
      vn: state.vn,
      ve: state.ve,
      vd: state.vd,
      headingRate: 0,
      pitchRate: 0,
      rollRate: 0,
      gear: state.gear,
      flaps: state.flaps,
      throttle: state.throttle,
      onGround: state.onGround,
      aircraft: state.aircraft,
      jump: false,
    };

    if (previous) {
      this.updateClock(track, raw, receivedAt);
      const gap = sample.t - previous.t;
      this.updateRate(track, gap);
      sample.jump = gap > MAX_SEGMENT_MS || this.isTeleport(previous, sample, gap);
      if (!sample.jump) {
        sample.headingRate = shortestArc(previous.heading, sample.heading) / gap;
        sample.pitchRate = (sample.pitch - previous.pitch) / gap;
        sample.rollRate = shortestArc(previous.roll, sample.roll) / gap;
        if (track.samples.length === 1 || previous.jump) {
          // The first sample of a run has no predecessor to take its rates from.
          previous.headingRate = sample.headingRate;
          previous.pitchRate = sample.pitchRate;
          previous.rollRate = sample.rollRate;
        }
      }
    }
    track.delayTarget = clamp(
      track.interval * (2 + Math.min(1.5, track.loss * 10)) + 3 * track.jitter,
      this.minDelay,
      this.maxDelay,
    );
    track.samples.push(sample);
    if (track.samples.length > CAPACITY) {
      track.samples.shift();
    }
  }

  private updateClock(track: Track, raw: number, receivedAt: number): void {
    const elapsed = Math.max(1, receivedAt - track.clockAt);
    const predicted = track.offset + track.drift * elapsed;
    const residual = raw - predicted;
    if (Math.abs(residual) > RESYNC_MS) {
      track.outliers += 1;
      if (track.outliers >= RESYNC_AFTER) {
        // The sender's timeline shifted for good (it was paused, or its tab slept): start over.
        track.offset = raw;
        track.drift = 0;
        track.clockAt = receivedAt;
        track.outliers = 0;
        track.playing = false;
      }
      return;
    }
    track.outliers = 0;
    track.offset = predicted + CLOCK_ALPHA * residual;
    // A simulation may run slower than real time (down to a crawl) but hardly faster.
    track.drift = clamp(track.drift + (CLOCK_BETA * residual) / elapsed, -0.25, 0.9);
    track.clockAt = receivedAt;
    track.jitter += 0.05 * (Math.abs(residual) - track.jitter);
  }

  private updateRate(track: Track, gap: number): void {
    if (gap < track.interval * 1.6) {
      track.interval += 0.1 * (gap - track.interval);
      track.longGaps = 0;
      track.loss += 0.01 * (0 - track.loss);
      return;
    }
    track.longGaps += 1;
    if (track.longGaps >= 4) {
      // Not loss: the sender really sends this slowly (a low frame rate). Adopt its rhythm.
      track.interval = Math.min(gap, MAX_SEGMENT_MS);
      track.longGaps = 0;
      return;
    }
    track.loss += 0.01 * (1 - track.loss);
  }

  /** True when the aircraft cannot have flown from `a` to `b` in `gap` ms. */
  private isTeleport(a: Sample, b: Sample, gap: number): boolean {
    metresPerDegree(a.lat, a.alt, scaleA);
    const north = (b.lat - a.lat) * scaleA.north;
    const east = shortestArc(a.lon, b.lon) * scaleA.east;
    const distance = Math.hypot(north, east, b.alt - a.alt);
    const speed = Math.max(Math.hypot(a.vn, a.ve, a.vd), Math.hypot(b.vn, b.ve, b.vd));
    return distance > speed * (gap / 1000) * 2 + 100;
  }

  /**
   * The pose of a player to draw at local time `now` (ms, same clock as push), or null when no
   * state has arrived yet. Fills and returns `out` when given, so the render loop allocates nothing.
   */
  sample(id: string, now: number, out?: RemotePose): RemotePose | null {
    const track = this.tracks.get(id);
    if (!track || track.samples.length === 0) {
      return null;
    }
    this.advance(track, now);
    const samples = track.samples;
    const pose = out ?? ({} as RemotePose);
    const playT = track.playT;

    let index = samples.length - 1;
    while (index > 0 && samples[index].t > playT) {
      index -= 1;
    }
    const a = samples[index];
    const b = index + 1 < samples.length ? samples[index + 1] : null;

    if (playT <= a.t) {
      // Before the first sample we have.
      this.copy(a, pose, a.t, 'held');
    } else if (b === null) {
      this.extrapolate(samples, playT, pose);
    } else if (b.jump) {
      this.copy(a, pose, playT, 'held');
    } else {
      this.interpolate(a, b, playT, pose);
    }

    // Forget history that playback has left well behind (always keeping one sample before it).
    let drop = 0;
    while (drop < index - 1 && samples[drop + 1].t < playT - KEEP_BEHIND_MS) {
      drop += 1;
    }
    if (drop > 0) {
      samples.splice(0, drop);
    }
    return pose;
  }

  /** Moves the playback position to where it should be at `now`. */
  private advance(track: Track, now: number): void {
    const elapsed = now - track.lastSampleAt;
    track.lastSampleAt = now;
    const targetRate = 1 - track.drift;
    if (!track.playing || elapsed < 0 || elapsed > 500) {
      // First frame, or the render loop was suspended: jump to the target, there is no motion to keep smooth.
      track.delay = track.delayTarget;
      track.delayRate = 0;
      track.playT = this.playbackTarget(track, now);
      track.playRate = targetRate;
      track.playing = true;
      return;
    }
    let remaining = elapsed;
    let at = now - elapsed;
    while (remaining > 0) {
      const h = Math.min(remaining, MAX_STEP_MS);
      remaining -= h;
      at += h;
      // Interpolation delay → its target (critically damped).
      const delayAccel =
        DELAY_OMEGA * DELAY_OMEGA * (track.delayTarget - track.delay) - 2 * DELAY_OMEGA * track.delayRate;
      track.delayRate += delayAccel * h;
      track.delay += track.delayRate * h;
      // Playback position → (local time − clock offset − delay), with the target's own rate fed
      // forward so that a steady drift is followed without lag.
      const target = this.playbackTarget(track, at);
      const rate = targetRate - track.delayRate;
      const accel = PLAY_OMEGA * PLAY_OMEGA * (target - track.playT) + 2 * PLAY_OMEGA * (rate - track.playRate);
      track.playRate = Math.max(0, track.playRate + accel * h);
      track.playT += track.playRate * h;
    }
    if (Math.abs(this.playbackTarget(track, now) - track.playT) > 1000) {
      track.playT = this.playbackTarget(track, now);
      track.playRate = targetRate;
    }
  }

  private playbackTarget(track: Track, at: number): number {
    // The clock model is only trusted a short while beyond the last state it was fitted to.
    const offset = track.offset + track.drift * clamp(at - track.clockAt, 0, 1000);
    return at - offset - track.delay;
  }

  private copy(s: Sample, pose: RemotePose, t: number, mode: PoseMode): void {
    pose.lat = s.lat;
    pose.lon = s.lon;
    pose.alt = s.alt;
    pose.heading = s.heading;
    pose.pitch = s.pitch;
    pose.roll = s.roll;
    pose.vn = s.vn;
    pose.ve = s.ve;
    pose.vd = s.vd;
    pose.gear = s.gear;
    pose.flaps = s.flaps;
    pose.throttle = s.throttle;
    pose.onGround = s.onGround;
    pose.aircraft = s.aircraft;
    pose.t = t;
    pose.mode = mode;
  }

  private interpolate(a: Sample, b: Sample, playT: number, pose: RemotePose): void {
    const span = b.t - a.t;
    const u = (playT - a.t) / span;
    const seconds = span / 1000;
    metresPerDegree(a.lat, a.alt, scaleA);
    metresPerDegree(b.lat, b.alt, scaleB);

    pose.lat = a.lat + hermite(u, b.lat - a.lat, (a.vn / scaleA.north) * seconds, (b.vn / scaleB.north) * seconds);
    pose.lon = wrap180(
      a.lon + hermite(u, shortestArc(a.lon, b.lon), (a.ve / scaleA.east) * seconds, (b.ve / scaleB.east) * seconds),
    );
    pose.alt = a.alt + hermite(u, b.alt - a.alt, -a.vd * seconds, -b.vd * seconds);

    pose.heading = wrap360(
      a.heading + hermite(u, shortestArc(a.heading, b.heading), a.headingRate * span, b.headingRate * span),
    );
    pose.pitch = clamp(a.pitch + hermite(u, b.pitch - a.pitch, a.pitchRate * span, b.pitchRate * span), -90, 90);
    pose.roll = wrap180(a.roll + hermite(u, shortestArc(a.roll, b.roll), a.rollRate * span, b.rollRate * span));

    pose.vn = a.vn + (b.vn - a.vn) * u;
    pose.ve = a.ve + (b.ve - a.ve) * u;
    pose.vd = a.vd + (b.vd - a.vd) * u;
    pose.gear = a.gear + (b.gear - a.gear) * u;
    pose.flaps = a.flaps + (b.flaps - a.flaps) * u;
    pose.throttle = a.throttle + (b.throttle - a.throttle) * u;
    const nearest = u < 0.5 ? a : b;
    pose.onGround = nearest.onGround;
    pose.aircraft = nearest.aircraft;
    pose.t = playT;
    pose.mode = 'interpolated';
  }

  /** Past the newest sample: carry on along its velocity (and measured acceleration), briefly. */
  private extrapolate(samples: Sample[], playT: number, pose: RemotePose): void {
    const last = samples[samples.length - 1];
    const overshoot = playT - last.t;
    const dtMs = Math.min(overshoot, this.maxExtrapolation);
    const dt = dtMs / 1000;

    let an = 0;
    let ae = 0;
    let ad = 0;
    const before = samples.length > 1 && !last.jump ? samples[samples.length - 2] : null;
    if (before) {
      const span = (last.t - before.t) / 1000;
      an = (last.vn - before.vn) / span;
      ae = (last.ve - before.ve) / span;
      ad = (last.vd - before.vd) / span;
      const magnitude = Math.hypot(an, ae, ad);
      if (magnitude > MAX_EXTRAPOLATION_ACCEL) {
        const k = MAX_EXTRAPOLATION_ACCEL / magnitude;
        an *= k;
        ae *= k;
        ad *= k;
      }
    }
    metresPerDegree(last.lat, last.alt, scaleA);
    const half = 0.5 * dt * dt;
    pose.lat = clamp(last.lat + (last.vn * dt + an * half) / scaleA.north, -90, 90);
    pose.lon = wrap180(last.lon + (last.ve * dt + ae * half) / scaleA.east);
    pose.alt = last.alt - (last.vd * dt + ad * half);
    pose.heading = wrap360(last.heading + last.headingRate * dtMs);
    pose.pitch = clamp(last.pitch + last.pitchRate * dtMs, -90, 90);
    pose.roll = wrap180(last.roll + last.rollRate * dtMs);
    pose.vn = last.vn + an * dt;
    pose.ve = last.ve + ae * dt;
    pose.vd = last.vd + ad * dt;
    pose.gear = last.gear;
    pose.flaps = last.flaps;
    pose.throttle = last.throttle;
    pose.onGround = last.onGround;
    pose.aircraft = last.aircraft;
    pose.t = last.t + dtMs;
    pose.mode = overshoot > this.maxExtrapolation ? 'held' : 'extrapolated';
  }
}
