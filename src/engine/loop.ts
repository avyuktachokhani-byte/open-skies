/**
 * Fixed-timestep accumulator for the engine's single requestAnimationFrame loop.
 * Pure (no DOM, no Cesium) so the stepping policy can be unit-tested with synthetic frame times.
 *
 * Policy (brief, Architecture 1): real frame time is clamped to 0.25 s and accumulated; physics
 * runs in fixed 1/120 s steps, at most 30 per frame. Whole steps that do not fit are dropped, so
 * a slow machine sees slow motion instead of a spiral of death. The leftover fraction of a step
 * becomes `alpha`, the factor for interpolating the render pose between the last two physics
 * states. While paused, physics does not step and `alpha` is frozen; rendering continues.
 */

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.25;
export const MAX_STEPS_PER_FRAME = 30;

/** Guards against 1/60 - 2 * (1/120) style rounding leaving a step "almost" due. */
const STEP_EPSILON = 1e-9;

export interface FrameTiming {
  /** Real seconds since the previous frame, after clamping to MAX_FRAME_DT (never negative). */
  dtReal: number;
  /** Fixed steps executed this frame. */
  steps: number;
  /** Whole steps discarded this frame because of the per-frame cap. */
  droppedSteps: number;
  /** 0..1 position of the render instant between the previous and the latest physics state. */
  alpha: number;
}

export class FixedStepLoop {
  /** When true, `advance` runs no physics steps and leaves `alpha` untouched. */
  paused = false;

  private accumulator = 0;
  private steps = 0;
  private readonly timing: FrameTiming = { dtReal: 0, steps: 0, droppedSteps: 0, alpha: 0 };

  /** Total fixed steps executed since construction or the last `reset`. */
  get stepCount(): number {
    return this.steps;
  }

  /** Simulated seconds since construction or the last `reset` (stepCount * FIXED_DT). */
  get simTime(): number {
    return this.steps * FIXED_DT;
  }

  /** Clears accumulated time and counters (used when the simulation restarts). */
  reset(): void {
    this.accumulator = 0;
    this.steps = 0;
    this.timing.dtReal = 0;
    this.timing.steps = 0;
    this.timing.droppedSteps = 0;
    this.timing.alpha = 0;
  }

  /**
   * Runs exactly one fixed step outside the frame rhythm (deterministic fast-forward for
   * tests). Counts towards `stepCount` / `simTime`; does nothing while paused.
   * @returns true when the step ran.
   */
  stepOnce(step: (dt: number) => void): boolean {
    if (this.paused) {
      return false;
    }
    step(FIXED_DT);
    this.steps += 1;
    return true;
  }

  /**
   * Advances by one rendered frame.
   * @param dtRealSeconds real time since the previous frame; non-finite or negative values count as 0.
   * @param step called once per fixed step with FIXED_DT.
   * @returns timing for this frame. The object is reused between calls; copy it to keep it.
   */
  advance(dtRealSeconds: number, step: (dt: number) => void): FrameTiming {
    const timing = this.timing;
    const dt = Number.isFinite(dtRealSeconds) && dtRealSeconds > 0 ? Math.min(dtRealSeconds, MAX_FRAME_DT) : 0;
    timing.dtReal = dt;
    timing.steps = 0;
    timing.droppedSteps = 0;

    if (this.paused) {
      return timing;
    }

    this.accumulator += dt;
    while (this.accumulator + STEP_EPSILON >= FIXED_DT && timing.steps < MAX_STEPS_PER_FRAME) {
      step(FIXED_DT);
      this.accumulator -= FIXED_DT;
      this.steps += 1;
      timing.steps += 1;
    }

    if (this.accumulator + STEP_EPSILON >= FIXED_DT) {
      const dropped = Math.floor((this.accumulator + STEP_EPSILON) / FIXED_DT);
      this.accumulator -= dropped * FIXED_DT;
      timing.droppedSteps = dropped;
    }

    timing.alpha = Math.min(1, Math.max(0, this.accumulator / FIXED_DT));
    return timing;
  }
}
