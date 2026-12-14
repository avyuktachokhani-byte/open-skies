import { WGS84_A, WGS84_E2 } from '@/lib/geo/wgs84';
import { type PlayerState, stateFromWire, stateToWire } from '@/shared/protocol';

/** Deterministic PRNG (mulberry32), so the simulated network is the same on every run. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEG = Math.PI / 180;

/** Metres per degree of latitude / longitude (WGS84), written independently of the code under test. */
export function metresPerDegree(latDeg: number, alt: number): { north: number; east: number } {
  const s = Math.sin(latDeg * DEG);
  const w = Math.sqrt(1 - WGS84_E2 * s * s);
  const m = (WGS84_A * (1 - WGS84_E2)) / (w * w * w);
  const n = WGS84_A / w;
  return { north: (m + alt) * DEG, east: (n + alt) * Math.cos(latDeg * DEG) * DEG };
}

export const TRUE_SPEED_MS = 70;
/** Standard-rate turn, 3°/s. */
export const TURN_RATE_RAD_S = 3 * DEG;
const LAT0 = 47.0;
const LON0 = 8.0;
const ALT0 = 1500;
const CLIMB_AMPLITUDE_M = 30;
const CLIMB_OMEGA = 0.3;
const HEADING0 = 350;

/**
 * The true path: a continuous standard-rate right turn at 70 m/s (a circle of about 1.3 km
 * radius, centripetal acceleration 3.7 m/s²) with a gentle sinusoidal climb and descent, banked,
 * starting on heading 350° so that the heading wraps through north again and again.
 * `tMs` is the sender's simulation time.
 */
export function truth(tMs: number): PlayerState {
  const t = tMs / 1000;
  const scale0 = metresPerDegree(LAT0, ALT0);
  const radius = TRUE_SPEED_MS / TURN_RATE_RAD_S;
  const psi = HEADING0 * DEG + TURN_RATE_RAD_S * t;
  const psi0 = HEADING0 * DEG;
  // Integrating v = V (cos ψ, sin ψ): north = R (sin ψ − sin ψ0), east = −R (cos ψ − cos ψ0),
  // laid out in degrees with the scale at the start point…
  const lat = LAT0 + (radius * (Math.sin(psi) - Math.sin(psi0))) / scale0.north;
  const lon = LON0 + (-radius * (Math.cos(psi) - Math.cos(psi0))) / scale0.east;
  const alt = ALT0 + CLIMB_AMPLITUDE_M * Math.sin(CLIMB_OMEGA * t);
  // …and the velocity is that path's exact time derivative, in metres at the current point.
  const scale = metresPerDegree(lat, alt);
  const vn = ((TRUE_SPEED_MS * Math.cos(psi)) / scale0.north) * scale.north;
  const ve = ((TRUE_SPEED_MS * Math.sin(psi)) / scale0.east) * scale.east;
  const vd = -CLIMB_AMPLITUDE_M * CLIMB_OMEGA * Math.cos(CLIMB_OMEGA * t);
  return {
    lat,
    lon,
    alt,
    heading: (((psi / DEG) % 360) + 360) % 360,
    pitch: 3 * Math.cos(CLIMB_OMEGA * t),
    roll: 21 + 4 * Math.sin(0.7 * t),
    vn,
    ve,
    vd,
    aircraft: 'c172s',
    gear: 1,
    flaps: 0,
    throttle: 0.6,
    onGround: false,
    t: tMs,
  };
}

/** Largest acceleration along the true path, m/s² (centripetal and vertical never peak together by more than this). */
export const TRUE_MAX_ACCEL = Math.hypot(
  TRUE_SPEED_MS * TURN_RATE_RAD_S,
  CLIMB_AMPLITUDE_M * CLIMB_OMEGA * CLIMB_OMEGA,
);

/** Position in metres in a fixed local frame (north, east, up) around the start point. */
export function localMetres(p: { lat: number; lon: number; alt: number }): [number, number, number] {
  const scale0 = metresPerDegree(LAT0, ALT0);
  return [(p.lat - LAT0) * scale0.north, (p.lon - LON0) * scale0.east, p.alt - ALT0];
}

export interface Packet {
  state: PlayerState;
  /** Local receive time, ms. */
  arrival: number;
}

export interface NetworkModel {
  /** Fraction of packets dropped. */
  loss: number;
  /** Mean one-way delay, ms. */
  delayMs: number;
  /** Uniform jitter, ± ms. */
  jitterMs: number;
  /** Difference between the local clock and the sender's simulation clock, ms. */
  clockOffsetMs: number;
  seed: number;
}

/**
 * States sampled from the true path at `hz`, passed through the real wire encoding (with its
 * rounding) and a lossy, jittery network. Sorted by arrival; TCP never reorders, so arrivals
 * are forced to be monotonic the way a stream delivers them.
 */
export function simulateNetwork(durationMs: number, hz: number, net: NetworkModel): Packet[] {
  const random = seededRandom(net.seed);
  const packets: Packet[] = [];
  let lastArrival = -Infinity;
  for (let k = 0; k * (1000 / hz) <= durationMs; k += 1) {
    const t = k * (1000 / hz);
    const lost = random() < net.loss;
    const jitter = (random() * 2 - 1) * net.jitterMs;
    if (lost) {
      continue;
    }
    const arrival = Math.max(lastArrival, t + net.clockOffsetMs + net.delayMs + jitter);
    lastArrival = arrival;
    packets.push({ state: stateFromWire(stateToWire(truth(t))), arrival });
  }
  return packets;
}
