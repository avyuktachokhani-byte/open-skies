import { describe, expect, it } from 'vitest';
import { type RemotePose, shortestArc, SnapshotBuffer } from '@/engine/net/snapshotBuffer';
import { type PlayerState, STATE_HZ } from '@/shared/protocol';
import { localMetres, type NetworkModel, simulateNetwork, TRUE_MAX_ACCEL, truth } from './trajectory';

const FRAME_MS = 1000 / 60;
const INTERVAL_MS = 1000 / STATE_HZ;

interface Quality {
  frames: number;
  /** Largest distance between the drawn position and the true path at the drawn time, m. */
  maxDeviationM: number;
  maxHeadingErrorDeg: number;
  maxRollErrorDeg: number;
  /** Largest frame-to-frame acceleration of the drawn position, m/s². */
  maxAccel: number;
  /** The same for an aircraft drawn at the newest received state (no buffer). */
  naiveMaxAccel: number;
  /** Largest deviation of the playback speed from real time, as a fraction. */
  maxRateError: number;
  /** Largest frame-to-frame heading step, degrees. */
  maxHeadingStepDeg: number;
  extrapolatedFrames: number;
  heldFrames: number;
  delayMs: number;
}

function maxSecondDifference(points: [number, number, number][]): number {
  const s2 = (FRAME_MS / 1000) ** 2;
  let max = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const ax = (points[i + 1][0] - 2 * points[i][0] + points[i - 1][0]) / s2;
    const ay = (points[i + 1][1] - 2 * points[i][1] + points[i - 1][1]) / s2;
    const az = (points[i + 1][2] - 2 * points[i][2] + points[i - 1][2]) / s2;
    max = Math.max(max, Math.hypot(ax, ay, az));
  }
  return max;
}

/** Plays two minutes of the true path through a simulated network and a 60 fps render loop. */
function measure(net: NetworkModel): Quality {
  const packets = simulateNetwork(130_000, STATE_HZ, net);
  const buffer = new SnapshotBuffer();
  const pose = {} as RemotePose;
  const drawn: [number, number, number][] = [];
  const naive: [number, number, number][] = [];
  const quality: Quality = {
    frames: 0,
    maxDeviationM: 0,
    maxHeadingErrorDeg: 0,
    maxRollErrorDeg: 0,
    maxAccel: 0,
    naiveMaxAccel: 0,
    maxRateError: 0,
    maxHeadingStepDeg: 0,
    extrapolatedFrames: 0,
    heldFrames: 0,
    delayMs: 0,
  };
  let next = 0;
  let previousT = 0;
  let previousHeading = 0;
  const start = packets[0].arrival + 1;
  const end = packets[packets.length - 1].arrival - 500;
  for (let now = start; now < end; now += FRAME_MS) {
    while (next < packets.length && packets[next].arrival <= now) {
      buffer.push('remote', packets[next].state, packets[next].arrival);
      next += 1;
    }
    const sampled = buffer.sample('remote', now, pose);
    if (!sampled) {
      throw new Error('no pose');
    }
    // The first eight seconds are left to the statistics (loss needs a while to be measured).
    if (now >= start + 8000) {
      const expected = truth(pose.t);
      const a = localMetres(pose);
      const b = localMetres(expected);
      quality.frames += 1;
      quality.maxDeviationM = Math.max(quality.maxDeviationM, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
      quality.maxHeadingErrorDeg = Math.max(quality.maxHeadingErrorDeg, Math.abs(shortestArc(pose.heading, expected.heading)));
      quality.maxRollErrorDeg = Math.max(quality.maxRollErrorDeg, Math.abs(shortestArc(pose.roll, expected.roll)));
      quality.maxRateError = Math.max(quality.maxRateError, Math.abs((pose.t - previousT) / FRAME_MS - 1));
      quality.maxHeadingStepDeg = Math.max(quality.maxHeadingStepDeg, Math.abs(shortestArc(previousHeading, pose.heading)));
      quality.extrapolatedFrames += pose.mode === 'extrapolated' ? 1 : 0;
      quality.heldFrames += pose.mode === 'held' ? 1 : 0;
      drawn.push(a);
      naive.push(localMetres(packets[next - 1].state));
    }
    previousT = pose.t;
    previousHeading = pose.heading;
  }
  quality.maxAccel = maxSecondDifference(drawn);
  quality.naiveMaxAccel = maxSecondDifference(naive);
  quality.delayMs = buffer.delayMs('remote');
  return quality;
}

const LOSSY: Omit<NetworkModel, 'seed'> = { loss: 0.1, delayMs: 80, jitterMs: 30, clockOffsetMs: 123_456.789 };

describe('SnapshotBuffer: smoothness on a curved path', () => {
  it('perfect network: the drawn aircraft is on the true path to within a millimetre', () => {
    const q = measure({ loss: 0, delayMs: 40, jitterMs: 0, clockOffsetMs: -5000, seed: 1 });
    expect(q.frames).toBeGreaterThan(7000);
    expect(q.maxDeviationM).toBeLessThan(0.002);
    expect(q.maxHeadingErrorDeg).toBeLessThan(0.02);
    expect(q.extrapolatedFrames + q.heldFrames).toBe(0);
    // Two packet intervals of delay when the network is clean.
    expect(q.delayMs).toBeGreaterThan(2 * INTERVAL_MS - 2);
    expect(q.delayMs).toBeLessThan(2 * INTERVAL_MS + 5);
  });

  it.each([1, 2, 3, 4, 5])('10 %% loss and ±30 ms jitter (network seed %i): no visible jitter', (seed) => {
    const q = measure({ ...LOSSY, seed });
    expect(q.frames).toBeGreaterThan(7000);
    // On the true path: closer than a centimetre, at every one of ~7300 frames.
    expect(q.maxDeviationM).toBeLessThan(0.01);
    expect(q.maxHeadingErrorDeg).toBeLessThan(0.05);
    expect(q.maxRollErrorDeg).toBeLessThan(0.05);
    // No second-derivative spikes: the drawn acceleration stays near the true 4.5 m/s² …
    expect(q.maxAccel).toBeLessThan(2 * TRUE_MAX_ACCEL);
    // … where drawing the newest packet as it arrives produces spikes thousands of times larger.
    expect(q.naiveMaxAccel).toBeGreaterThan(10_000);
    // Time flows evenly (within 3 % of real time), so speed looks constant.
    expect(q.maxRateError).toBeLessThan(0.03);
    // The heading turns 3°/s, i.e. 0.05° per frame; no frame may jump.
    expect(q.maxHeadingStepDeg).toBeLessThan(0.07);
    // It never runs dry, and needs to extrapolate in fewer than one frame in a hundred.
    expect(q.heldFrames).toBe(0);
    expect(q.extrapolatedFrames).toBeLessThan(q.frames / 100);
    // The delay adapted to the conditions: about three to four packet intervals.
    expect(q.delayMs).toBeGreaterThan(2.5 * INTERVAL_MS);
    expect(q.delayMs).toBeLessThan(4.5 * INTERVAL_MS);
  });

  it('twice as bad (20 % loss, ±50 ms): still on the path, the delay grows instead', () => {
    const q = measure({ loss: 0.2, delayMs: 120, jitterMs: 50, clockOffsetMs: 0, seed: 9 });
    expect(q.maxDeviationM).toBeLessThan(0.02);
    expect(q.heldFrames).toBe(0);
    expect(q.maxAccel).toBeLessThan(4 * TRUE_MAX_ACCEL);
    expect(q.delayMs).toBeGreaterThan(4 * INTERVAL_MS);
  });
});

function simple(overrides: Partial<PlayerState>): PlayerState {
  return {
    lat: 0,
    lon: 0,
    alt: 1000,
    heading: 0,
    pitch: 0,
    roll: 0,
    vn: 0,
    ve: 0,
    vd: 0,
    aircraft: 'c172s',
    gear: 0,
    flaps: 0,
    throttle: 0.5,
    onGround: false,
    t: 0,
    ...overrides,
  };
}

/** Feeds states at a steady rhythm and renders at 60 fps; returns every drawn pose. */
function play(
  states: PlayerState[],
  options: { until: number; latencyMs?: number } = { until: 0 },
): { poses: RemotePose[]; buffer: SnapshotBuffer } {
  const buffer = new SnapshotBuffer();
  const latency = options.latencyMs ?? 20;
  const poses: RemotePose[] = [];
  let next = 0;
  for (let now = states[0].t + latency; now <= options.until; now += FRAME_MS) {
    while (next < states.length && states[next].t + latency <= now) {
      buffer.push('p', states[next], states[next].t + latency);
      next += 1;
    }
    const pose = buffer.sample('p', now);
    if (pose) {
      poses.push({ ...pose });
    }
  }
  return { poses, buffer };
}

describe('SnapshotBuffer: angles', () => {
  it('shortestArc picks the short way round', () => {
    expect(shortestArc(359, 1)).toBe(2);
    expect(shortestArc(1, 359)).toBe(-2);
    expect(shortestArc(10, 190)).toBe(180);
    expect(shortestArc(170, -170)).toBe(20);
    expect(shortestArc(0, 720)).toBe(0);
  });

  it('heading 359° → 1° passes through north, never through south', () => {
    // 2° per packet interval, crossing north.
    const states = Array.from({ length: 40 }, (_, k) => simple({ t: k * INTERVAL_MS, heading: (340 + 2 * k) % 360 }));
    const { poses } = play(states, { until: 39 * INTERVAL_MS });
    expect(poses.length).toBeGreaterThan(100);
    for (const pose of poses) {
      // Always within the swept sector 340°…58°, i.e. never anywhere near 180°.
      expect(Math.abs(shortestArc(0, pose.heading))).toBeLessThan(60);
    }
    for (let i = 1; i < poses.length; i += 1) {
      const step = shortestArc(poses[i - 1].heading, poses[i].heading);
      expect(step).toBeGreaterThanOrEqual(-1e-9);
      expect(step).toBeLessThan(1);
    }
    expect(poses.some((p) => p.heading > 350)).toBe(true);
    expect(poses.some((p) => p.heading < 10)).toBe(true);
  });

  it('roll through ±180° (inverted) and longitude across the date line take the short way too', () => {
    const states = Array.from({ length: 30 }, (_, k) =>
      simple({
        t: k * INTERVAL_MS,
        roll: ((170 + 2 * k + 180) % 360) - 180,
        // 250 m/s eastwards along the equator, starting just west of the date line.
        lon: ((179.999 + (k * INTERVAL_MS * 0.25) / 111_319.49 + 180) % 360) - 180,
        ve: 250,
      }),
    );
    const { poses } = play(states, { until: 29 * INTERVAL_MS });
    for (let i = 1; i < poses.length; i += 1) {
      expect(Math.abs(shortestArc(poses[i - 1].roll, poses[i].roll))).toBeLessThan(1);
      const eastwards = shortestArc(poses[i - 1].lon, poses[i].lon);
      expect(eastwards).toBeGreaterThanOrEqual(0);
      expect(eastwards).toBeLessThan(0.0001);
    }
    expect(poses.some((p) => p.lon > 179.99)).toBe(true);
    expect(poses.some((p) => p.lon < -179.99)).toBe(true);
    expect(poses.every((p) => Math.abs(p.lon) <= 180 && Math.abs(p.roll) <= 180)).toBe(true);
  });
});

describe('SnapshotBuffer: when packets stop', () => {
  const eastwards = (count: number) =>
    Array.from({ length: count }, (_, k) => {
      const t = k * INTERVAL_MS;
      // 100 m/s east along the equator: 1° of longitude is 111 319.49 m there.
      return simple({ t, ve: 100, lon: (t * 0.1) / 111_319.49, heading: 90 });
    });

  it('extrapolates along the velocity for at most 250 ms, then holds still', () => {
    const states = eastwards(31);
    const lastT = states[30].t;
    const { poses } = play(states, { until: lastT + 3000 });
    // Only what is drawn once the stream has stopped (before the first interpolation the pose is
    // also 'held', at the first sample).
    const lastInterpolated = poses.findLastIndex((p) => p.mode === 'interpolated');
    expect(lastInterpolated).toBeGreaterThan(0);
    const after = poses.slice(lastInterpolated + 1);
    expect(after.every((p) => p.mode !== 'interpolated')).toBe(true);
    const extrapolated = after.filter((p) => p.mode === 'extrapolated');
    const held = after.filter((p) => p.mode === 'held');
    expect(extrapolated.length).toBeGreaterThan(5);
    expect(held.length).toBeGreaterThan(100);

    // While extrapolating the aircraft keeps moving east at 100 m/s.
    for (const pose of extrapolated) {
      const expectedLon = (pose.t * 0.1) / 111_319.49;
      expect(Math.abs(pose.lon - expectedLon) * 111_319.49).toBeLessThan(0.01);
      expect(pose.t - lastT).toBeLessThanOrEqual(250 + 1e-9);
    }
    // Then it stops exactly 250 ms (25 m) past the last state and stays there.
    const stop = held[held.length - 1];
    expect(stop.t).toBeCloseTo(lastT + 250, 6);
    expect((stop.lon - states[30].lon) * 111_319.49).toBeCloseTo(25, 2);
    expect(new Set(held.map((p) => p.lon)).size).toBe(1);
  });

  it('extrapolation follows a turn using the measured acceleration', () => {
    // A 3°/s turn at 70 m/s, cut off after 3 s; compare the pose 200 ms past the last state.
    const packets = simulateNetwork(3000, STATE_HZ, { loss: 0, delayMs: 20, jitterMs: 0, clockOffsetMs: 0, seed: 1 });
    const buffer = new SnapshotBuffer();
    let next = 0;
    let checked = 0;
    const lastT = packets[packets.length - 1].state.t;
    for (let now = packets[0].arrival; now < lastT + 600; now += FRAME_MS) {
      while (next < packets.length && packets[next].arrival <= now) {
        buffer.push('p', packets[next].state, packets[next].arrival);
        next += 1;
      }
      const pose = buffer.sample('p', now);
      if (pose?.mode === 'extrapolated') {
        const a = localMetres(pose);
        const b = localMetres(truth(pose.t));
        // Constant-velocity extrapolation would be off by ½·a·t² ≈ 11 cm at 250 ms; this is within 2 cm.
        expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.02);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('returns null for unknown players and forgets removed ones', () => {
    const buffer = new SnapshotBuffer();
    expect(buffer.sample('nobody', 0)).toBeNull();
    buffer.push('p', simple({ t: 0 }), 10);
    expect(buffer.has('p')).toBe(true);
    expect(buffer.ids()).toEqual(['p']);
    // One state only: there is nothing to interpolate with, the pose is that state.
    expect(buffer.sample('p', 20)).toMatchObject({ lat: 0, lon: 0, mode: 'held' });
    buffer.remove('p');
    expect(buffer.sample('p', 30)).toBeNull();
  });
});

describe('SnapshotBuffer: discontinuities', () => {
  it('a teleport (respawn, "fly to") is shown as a jump, never as a streak across the map', () => {
    const states: PlayerState[] = [];
    for (let k = 0; k < 60; k += 1) {
      const t = k * INTERVAL_MS;
      const jumped = k >= 30;
      states.push(simple({ t, lat: jumped ? 48.8584 : 0, lon: jumped ? 2.2945 : (t * 0.1) / 111_319.49, ve: jumped ? 0 : 100 }));
    }
    const { poses } = play(states, { until: 59 * INTERVAL_MS });
    // Every drawn position is at one of the two places, never in between.
    for (const pose of poses) {
      const nearStart = Math.abs(pose.lat) < 0.01 && Math.abs(pose.lon) < 0.01;
      const nearParis = Math.abs(pose.lat - 48.8584) < 1e-6 && Math.abs(pose.lon - 2.2945) < 1e-6;
      expect(nearStart || nearParis).toBe(true);
    }
    expect(poses[poses.length - 1].lat).toBeCloseTo(48.8584, 6);
  });

  it('ignores duplicates and older states (a paused sender repeats its timestamp)', () => {
    const buffer = new SnapshotBuffer();
    buffer.push('p', simple({ t: 1000, lon: 1 }), 1020);
    buffer.push('p', simple({ t: 1066, lon: 2 }), 1086);
    buffer.push('p', simple({ t: 1066, lon: 99 }), 1150);
    buffer.push('p', simple({ t: 1010, lon: 98 }), 1160);
    const pose = buffer.sample('p', 5000);
    expect(pose?.lon).toBe(2);
  });

  it('a sender whose clock restarts (respawn resets its simulation time) is picked up at once', () => {
    const before = Array.from({ length: 30 }, (_, k) => simple({ t: 50_000 + k * INTERVAL_MS, lat: 10 }));
    const after = Array.from({ length: 30 }, (_, k) => simple({ t: k * INTERVAL_MS, lat: 20 }));
    const buffer = new SnapshotBuffer();
    let now = 0;
    for (const s of before) {
      now += INTERVAL_MS;
      buffer.push('p', s, now);
      buffer.sample('p', now);
    }
    let lastPose: RemotePose | null = null;
    for (const s of after) {
      now += INTERVAL_MS;
      buffer.push('p', s, now);
      lastPose = buffer.sample('p', now);
    }
    expect(lastPose?.lat).toBe(20);
    expect(lastPose?.mode).toBe('interpolated');
  });

  it('after a pause of the sender the timeline is re-anchored instead of extrapolating forever', () => {
    const buffer = new SnapshotBuffer();
    let now = 0;
    let t = 0;
    const step = () => {
      now += INTERVAL_MS;
      buffer.push('p', simple({ t, lon: (t * 0.1) / 111_319.49, ve: 100 }), now);
    };
    for (let k = 0; k < 45; k += 1) {
      t += INTERVAL_MS;
      step();
      buffer.sample('p', now);
    }
    // Ten seconds pass locally while the sender's simulation stands still.
    now += 10_000;
    let pose: RemotePose | null = null;
    for (let k = 0; k < 45; k += 1) {
      t += INTERVAL_MS;
      step();
      pose = buffer.sample('p', now);
    }
    expect(pose?.mode).toBe('interpolated');
    // Playing back about one interpolation delay behind the newest state.
    expect(t - (pose?.t ?? 0)).toBeGreaterThan(INTERVAL_MS);
    expect(t - (pose?.t ?? 0)).toBeLessThan(5 * INTERVAL_MS);
  });

  it('a sender running in slow motion (half speed) is followed without stalling', () => {
    // The sender's simulation advances 33 ms per 67 ms of real time; its states say so.
    const buffer = new SnapshotBuffer();
    const modes = new Map<string, number>();
    let next = 0;
    for (let now = 0; now < 60_000; now += FRAME_MS) {
      while (next * INTERVAL_MS <= now) {
        const t = next * INTERVAL_MS * 0.5;
        buffer.push('p', simple({ t, lon: (t * 0.1) / 111_319.49, ve: 100 }), next * INTERVAL_MS + 30);
        next += 1;
      }
      const pose = buffer.sample('p', now);
      if (pose && now > 20_000) {
        modes.set(pose.mode, (modes.get(pose.mode) ?? 0) + 1);
        // On the path (the pose's own timestamp says where it should be).
        expect(Math.abs(pose.lon - (pose.t * 0.1) / 111_319.49) * 111_319.49).toBeLessThan(0.01);
      }
    }
    expect(modes.get('held') ?? 0).toBe(0);
    expect(modes.get('interpolated') ?? 0).toBeGreaterThan(2000);
  });

  it('adapts to a sender that only manages 5 states per second', () => {
    const buffer = new SnapshotBuffer();
    let held = 0;
    let frames = 0;
    let next = 0;
    for (let now = 0; now < 30_000; now += FRAME_MS) {
      while (next * 200 + 25 <= now) {
        const t = next * 200;
        buffer.push('p', simple({ t, lon: (t * 0.1) / 111_319.49, ve: 100 }), t + 25);
        next += 1;
      }
      const pose = buffer.sample('p', now);
      if (pose && now > 10_000) {
        frames += 1;
        held += pose.mode === 'held' ? 1 : 0;
        expect(Math.abs(pose.lon - (pose.t * 0.1) / 111_319.49) * 111_319.49).toBeLessThan(0.01);
      }
    }
    expect(frames).toBeGreaterThan(1000);
    expect(held).toBe(0);
    expect(buffer.stats('p')?.intervalMs).toBeCloseTo(200, 0);
    expect(buffer.delayMs('p')).toBeGreaterThanOrEqual(400);
  });
});
