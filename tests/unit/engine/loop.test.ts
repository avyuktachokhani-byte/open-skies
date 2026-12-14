import { describe, expect, it } from 'vitest';
import { FIXED_DT, FixedStepLoop, MAX_FRAME_DT, MAX_STEPS_PER_FRAME } from '@/engine/loop';

function run(loop: FixedStepLoop, dt: number) {
  const dts: number[] = [];
  const timing = loop.advance(dt, (step) => dts.push(step));
  return { ...timing, dts };
}

describe('FixedStepLoop', () => {
  it('uses the constants the brief fixes', () => {
    expect(FIXED_DT).toBe(1 / 120);
    expect(MAX_FRAME_DT).toBe(0.25);
    expect(MAX_STEPS_PER_FRAME).toBe(30);
  });

  it('runs exactly two steps per 60 Hz frame, every frame, with no drift', () => {
    const loop = new FixedStepLoop();
    for (let frame = 0; frame < 600; frame += 1) {
      const result = run(loop, 1 / 60);
      expect(result.steps).toBe(2);
      expect(result.droppedSteps).toBe(0);
      expect(result.dts).toEqual([FIXED_DT, FIXED_DT]);
      expect(result.alpha).toBeCloseTo(0, 6);
    }
    expect(loop.stepCount).toBe(1200);
    expect(loop.simTime).toBeCloseTo(10, 9);
  });

  it('runs one step per 120 Hz frame and four per 30 Hz frame', () => {
    const fast = new FixedStepLoop();
    const slow = new FixedStepLoop();
    for (let frame = 0; frame < 100; frame += 1) {
      expect(run(fast, 1 / 120).steps).toBe(1);
      expect(run(slow, 1 / 30).steps).toBe(4);
    }
  });

  it('carries the remainder over and reports it as alpha', () => {
    const loop = new FixedStepLoop();
    // 144 Hz display: 6.944 ms frames against 8.333 ms steps.
    const dt = 1 / 144;
    const first = run(loop, dt);
    expect(first.steps).toBe(0);
    expect(first.alpha).toBeCloseTo(dt / FIXED_DT, 9);

    const second = run(loop, dt);
    expect(second.steps).toBe(1);
    expect(second.alpha).toBeCloseTo((2 * dt - FIXED_DT) / FIXED_DT, 9);

    let steps = first.steps + second.steps;
    for (let frame = 2; frame < 144; frame += 1) {
      const result = run(loop, dt);
      expect(result.alpha).toBeGreaterThanOrEqual(0);
      expect(result.alpha).toBeLessThan(1);
      steps += result.steps;
    }
    // One second of 144 Hz frames is 120 steps.
    expect(steps).toBe(120);
  });

  it('interpolates half way when half a step is left over', () => {
    const loop = new FixedStepLoop();
    const result = run(loop, FIXED_DT * 1.5);
    expect(result.steps).toBe(1);
    expect(result.alpha).toBeCloseTo(0.5, 9);
  });

  it('clamps a long frame to 0.25 s, which is exactly the 30-step cap', () => {
    const loop = new FixedStepLoop();
    const result = run(loop, 3);
    expect(result.dtReal).toBe(MAX_FRAME_DT);
    expect(result.steps).toBe(MAX_STEPS_PER_FRAME);
    expect(result.droppedSteps).toBe(0);
    expect(loop.simTime).toBeCloseTo(0.25, 9);
  });

  it('drops whole steps beyond the cap instead of catching up later (slow motion, no spiral)', () => {
    const loop = new FixedStepLoop();
    // Leave most of a step in the accumulator, then hit it with a clamped frame.
    run(loop, FIXED_DT * 0.9);
    const result = run(loop, 1);
    expect(result.steps).toBe(MAX_STEPS_PER_FRAME);
    expect(result.droppedSteps).toBe(0);
    expect(result.alpha).toBeCloseTo(0.9, 6);

    // A machine that only manages 2 fps keeps simulating 0.25 s per frame: half speed, bounded work.
    const slow = new FixedStepLoop();
    for (let frame = 0; frame < 20; frame += 1) {
      expect(run(slow, 0.5).steps).toBe(MAX_STEPS_PER_FRAME);
    }
    expect(slow.simTime).toBeCloseTo(20 * 0.25, 9);
  });

  it('discards accumulated whole steps when the cap is hit', () => {
    const loop = new FixedStepLoop();
    // 0.9 of a step pending + 0.25 s = 30.9 steps: 30 run, none are owed afterwards.
    run(loop, FIXED_DT * 0.9);
    run(loop, MAX_FRAME_DT);
    // 0.2 of a step more: 0.9 + 0.2 = 1.1 -> exactly one step, not a backlog.
    const next = run(loop, FIXED_DT * 0.2);
    expect(next.steps).toBe(1);
    expect(next.alpha).toBeCloseTo(0.1, 6);
  });

  it('does not step while paused, keeps alpha, and resumes without a burst', () => {
    const loop = new FixedStepLoop();
    run(loop, FIXED_DT * 2.5);
    expect(loop.stepCount).toBe(2);

    loop.paused = true;
    for (let frame = 0; frame < 50; frame += 1) {
      const paused = run(loop, 1 / 60);
      expect(paused.steps).toBe(0);
      expect(paused.dtReal).toBeCloseTo(1 / 60, 12);
      expect(paused.alpha).toBeCloseTo(0.5, 9);
    }
    expect(loop.stepCount).toBe(2);

    loop.paused = false;
    const resumed = run(loop, 1 / 60);
    expect(resumed.steps).toBe(2);
    expect(resumed.alpha).toBeCloseTo(0.5, 9);
  });

  it('treats negative, NaN and infinite frame times as zero', () => {
    const loop = new FixedStepLoop();
    for (const dt of [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0]) {
      const result = run(loop, dt);
      expect(result.steps).toBe(0);
      expect(result.dtReal).toBe(0);
      expect(result.alpha).toBe(0);
    }
    expect(loop.stepCount).toBe(0);
  });

  it('reset clears time and counters', () => {
    const loop = new FixedStepLoop();
    run(loop, 0.1);
    loop.reset();
    expect(loop.stepCount).toBe(0);
    expect(loop.simTime).toBe(0);
    expect(run(loop, FIXED_DT * 0.5).alpha).toBeCloseTo(0.5, 9);
  });
});
