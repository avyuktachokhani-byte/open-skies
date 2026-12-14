/**
 * The browser runtime. Framework-free: React only creates and disposes it.
 *
 * The Engine owns the Cesium viewer and the single requestAnimationFrame loop
 * (brief, Architecture 1). Each frame:
 *   1. accumulate real time and run fixed 1/120 s steps   -> subsystem.fixedStep(dt)
 *   2. per-frame update with the interpolation factor     -> subsystem.frame(dtReal, alpha)
 *   3. world housekeeping (quality controller, load progress)
 *   4. viewer.resize() + viewer.render()
 *
 * SEAM for gameplay code: everything that simulates or draws (flight model, cameras, input,
 * audio, networking, HUD feeds) is an `EngineSubsystem` attached with `engine.register(...)`.
 * Subsystems run in registration order, so register producers (input, physics) before
 * consumers (cameras), and whatever positions the camera last.
 */
import { NO_E2E, parseE2EFlags, readWorldKeys, type E2EFlags, type WorldKeys } from '@/lib/config';
import { INITIAL_WORLD_STATE, worldStore } from '@/state/worldStore';
import { installE2EHook, type OpenSkiesE2E } from './e2eHook';
import { FixedStepLoop } from './loop';
import { World } from './world/World';
import type { QualityChoice } from './world/quality';
import { createViewer, type WorldViewer } from './world/viewer';

export interface EngineSubsystem {
  /** Short identifier used in error reports. */
  readonly name: string;
  /** Advance simulation state by exactly `dt` seconds (always FIXED_DT). Not called while paused. */
  fixedStep?(dt: number): void;
  /**
   * Once per rendered frame, after the fixed steps and before the scene renders.
   * @param dtReal real seconds since the previous frame (clamped to 0.25).
   * @param alpha 0..1: where the render instant lies between the previous and latest fixed step.
   */
  frame?(dtReal: number, alpha: number): void;
  /** Release everything the subsystem holds. Called on unregister and on engine disposal. */
  dispose?(): void;
}

export interface EngineOptions {
  /** Element that receives the WebGL canvas; must be laid out with a non-zero size. */
  container: HTMLElement;
  /** Element that receives the attribution line. It must stay visible and unobstructed. */
  creditContainer: HTMLElement;
  /** Element the attribution pop-up covers. Defaults to `container`. */
  creditViewport?: HTMLElement;
  /** Scenery keys. Defaults to the NEXT_PUBLIC_* values baked into the build. */
  keys?: WorldKeys;
  /** Test switches. Defaults to the ones parsed from the page URL (`?e2e=1...`). */
  e2e?: E2EFlags;
  /** Initial graphics quality. Defaults to 'auto'. */
  quality?: QualityChoice;
  /**
   * Registers the gameplay subsystems. Runs once, after the viewer and world objects exist and
   * before the first frame and before scenery starts loading, so cameras registered here
   * decide which part of the world loads first.
   */
  setup?: (engine: Engine) => void;
  /** Aborting disposes the engine; `Engine.create` then rejects with the abort reason. */
  signal?: AbortSignal;
}

const CONTEXT_LOST_MESSAGE =
  'The browser took the 3D graphics away from this page. This can happen when the device runs low on graphics memory or the graphics driver restarts.';

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export class Engine {
  readonly viewer: WorldViewer;
  readonly world: World;
  readonly loop = new FixedStepLoop();
  /** The `window.__openSkies` object when the page was opened with `?e2e=1`, else null. */
  readonly e2e: OpenSkiesE2E | null;

  private readonly subsystems: EngineSubsystem[] = [];
  private readonly cleanups: (() => void)[] = [];
  private rafHandle: number | null = null;
  private lastFrameMs: number | null = null;
  private lastBusySeconds = 0;
  private frames = 0;
  private isDisposed = false;
  private failed = false;

  private constructor(options: EngineOptions) {
    const e2e = options.e2e ?? (typeof window === 'undefined' ? NO_E2E : parseE2EFlags(window.location.search));

    this.viewer = createViewer({
      container: options.container,
      creditContainer: options.creditContainer,
      creditViewport: options.creditViewport ?? options.container,
    });
    // Surface render failures as exceptions from viewer.render() so the frame handler reports them.
    this.viewer.scene.rethrowRenderErrors = true;

    this.world = new World(this.viewer, { keys: options.keys ?? readWorldKeys(), e2e });
    if (options.quality !== undefined) {
      this.world.quality.setChoice(options.quality);
    }

    const canvas = this.viewer.canvas;
    const onContextLost = (event: Event) => {
      event.preventDefault();
      this.fail(CONTEXT_LOST_MESSAGE, null);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    this.cleanups.push(() => canvas.removeEventListener('webglcontextlost', onContextLost));

    if (e2e.enabled) {
      const hook = installE2EHook(this);
      this.e2e = hook.api;
      this.cleanups.push(hook.uninstall);
    } else {
      this.e2e = null;
    }
  }

  /**
   * Creates the engine, starts rendering immediately (so the globe is on screen while scenery
   * loads) and resolves once the world's initial mode is running. On failure or abort the
   * engine is disposed before the promise rejects.
   */
  static async create(options: EngineOptions): Promise<Engine> {
    options.signal?.throwIfAborted();
    worldStore.setState({ stage: 'viewer', progress: 0.25, fatalError: null });

    const engine = new Engine(options);
    const onAbort = () => engine.dispose();
    options.signal?.addEventListener('abort', onAbort, { once: true });
    engine.cleanups.push(() => options.signal?.removeEventListener('abort', onAbort));

    try {
      options.setup?.(engine);
      engine.start();
      await engine.world.start();
    } catch (error) {
      engine.dispose();
      throw error;
    }
    options.signal?.throwIfAborted();
    return engine;
  }

  get disposed(): boolean {
    return this.isDisposed;
  }

  /** Frames rendered since creation. */
  get frameCount(): number {
    return this.frames;
  }

  /** Simulated seconds (fixed steps * 1/120) since creation. */
  get simTime(): number {
    return this.loop.simTime;
  }

  get paused(): boolean {
    return this.loop.paused;
  }

  /** While paused the simulation does not step; rendering and `frame()` callbacks continue. */
  setPaused(paused: boolean): void {
    this.loop.paused = paused;
  }

  /**
   * Attaches a subsystem to the loop (see the SEAM note at the top of this file).
   * @returns a function that detaches the subsystem and calls its `dispose()`.
   */
  register(subsystem: EngineSubsystem): () => void {
    this.subsystems.push(subsystem);
    return () => {
      const index = this.subsystems.indexOf(subsystem);
      if (index >= 0) {
        this.subsystems.splice(index, 1);
        subsystem.dispose?.();
      }
    };
  }

  /** Starts (or resumes) the frame loop. Called by `Engine.create`. */
  start(): void {
    if (this.isDisposed || this.rafHandle !== null) {
      return;
    }
    this.lastFrameMs = null;
    this.rafHandle = requestAnimationFrame(this.onAnimationFrame);
  }

  /** Stops the frame loop without releasing anything. */
  stop(): void {
    if (this.rafHandle !== null) {
      cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
  }

  /** Stops the loop and releases the subsystems, the world, the viewer and its WebGL context. Idempotent. */
  dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.stop();
    for (const subsystem of this.subsystems.splice(0).reverse()) {
      subsystem.dispose?.();
    }
    for (const cleanup of this.cleanups.splice(0)) {
      cleanup();
    }
    this.world.dispose();
    if (!this.viewer.isDestroyed()) {
      this.viewer.destroy();
    }
    worldStore.setState(INITIAL_WORLD_STATE);
  }

  private readonly onAnimationFrame = (nowMs: number): void => {
    this.rafHandle = null;
    if (this.isDisposed) {
      return;
    }
    const startedMs = performance.now();
    const dtSeconds = this.lastFrameMs === null ? 0 : (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;

    try {
      const timing = this.loop.advance(dtSeconds, this.runFixedStep);
      for (const subsystem of this.subsystems) {
        subsystem.frame?.(timing.dtReal, timing.alpha);
      }
      this.world.frame(dtSeconds, this.lastBusySeconds);
      this.viewer.resize();
      this.viewer.render();
      this.frames += 1;
    } catch (error) {
      // A lost context makes the next render throw before the browser delivers the
      // 'webglcontextlost' event; report the cause, not the symptom.
      if (this.isContextLost()) {
        this.fail(CONTEXT_LOST_MESSAGE, null);
      } else {
        this.fail('The 3D renderer stopped because of an error.', error);
      }
      return;
    }

    this.lastBusySeconds = (performance.now() - startedMs) / 1000;
    this.rafHandle = requestAnimationFrame(this.onAnimationFrame);
  };

  private readonly runFixedStep = (dt: number): void => {
    for (const subsystem of this.subsystems) {
      subsystem.fixedStep?.(dt);
    }
  };

  private isContextLost(): boolean {
    const canvas = this.viewer.canvas;
    // getContext returns the context Cesium already created for whichever WebGL version it chose.
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    return gl === null || gl.isContextLost();
  }

  /**
   * Stops the loop and publishes an unrecoverable error; the shell shows it with a retry button.
   * Only the first failure is reported: later ones are consequences of it.
   * @param cause the thrown value, or null when the summary already says everything.
   */
  private fail(summary: string, cause: unknown): void {
    if (this.isDisposed || this.failed) {
      return;
    }
    this.failed = true;
    this.stop();
    if (cause === null) {
      console.error(summary);
      worldStore.setState({ fatalError: summary });
    } else {
      console.error(summary, cause);
      worldStore.setState({ fatalError: `${summary} (${describeError(cause)})` });
    }
  }
}
