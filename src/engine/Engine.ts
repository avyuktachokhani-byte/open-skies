/**
 * The browser runtime. Framework-free: React only creates and disposes it.
 *
 * The Engine owns the Cesium viewer, the world, the player's aircraft and the single
 * requestAnimationFrame loop (brief, Architecture 1). Each frame:
 *   1. accumulate real time and run fixed 1/120 s steps   -> subsystem.fixedStep(dt)
 *   2. per-frame update with the interpolation factor     -> subsystem.frame(dtReal, alpha)
 *   3. world housekeeping (quality controller, terrain prefetch around the aircraft, scenery
 *      layers, load progress)
 *   4. viewer.resize() + viewer.render()
 * Built-in subsystems, in order: input (keyboard -> controls), flight (physics, ground,
 * collision, spawn), aircraft (the exterior model), cameras. More can be attached with
 * `engine.register(...)`; they run after the built-in ones.
 *
 * API FOR THE UI (React reads low-frequency state from src/state/flightStore.ts and
 * worldStore.ts, and calls these):
 *
 *   engine.telemetry                      FlightTelemetry: live values, mutated in place once per
 *                                         frame. Read it in `useTelemetry` (a throttled rAF hook),
 *                                         never copy it into React state at frame rate.
 *   engine.spawn(request)                 Promise<SpawnResult>. { latDeg, lonDeg, headingDeg,
 *                                         mode: 'air' | 'ground', aglM? }. Waits for the ground data
 *                                         around the point (progress in flightStore.spawn), holding
 *                                         the simulation, then places the aircraft: 'air' = flying,
 *                                         trimmed, aglM (default 600) above the HIGHEST ground of the
 *                                         run-in area; 'ground' = parked, parking brake set.
 *   engine.teleport(latDeg, lonDeg, o?)   spawn() in the air at a place, keeping the present heading
 *                                         unless o.headingDeg is given; o.aglM, o.mode as in spawn.
 *   engine.reset()                        respawn 600 m above the ground where the aircraft is now.
 *   engine.setAircraft(id)                swap the flight model and the 3D model in place: same
 *                                         position and heading; flying -> trimmed at the new type's
 *                                         cruise-safe speed at the same altitude; parked -> parked.
 *   engine.setPaused(b) / togglePause()   physics stops, rendering and cameras continue.
 *   engine.paused
 *   engine.setView(v) / toggleView()      'external' (chase camera) | 'cockpit' (first person at the
 *   engine.view                           pilot's eye, own aircraft hidden).
 *   engine.setHandlingMode(m)             'assisted' | 'realistic'.
 *   engine.setKeyboardEnabled(b)          false while a menu / dialog is open (keys stop flying the
 *                                         aircraft, held keys are released); true again after.
 *   engine.controls                       ControlState, for on-screen controls and gamepads:
 *                                         setStick(pitch, roll), setRudder(yaw), setBrake(0..1),
 *                                         setTrim(-1..1), setThrottle / adjustThrottle, stepFlaps(+-1)
 *                                         / setFlapIndex, toggleGear / setGear, toggleSpoilers /
 *                                         setSpoiler, toggleParkingBrake / setParkingBrake, and the
 *                                         matching getters (pitch, roll, yaw, throttle, brake, ...).
 *   engine.performAction(a)               what a one-shot key does ('flapsDown', 'gear', 'view', 'map',
 *                                         'pause'...; input/bindings.ts PressAction), for buttons.
 *   engine.touch                          the on-screen controls' held stick / rudder / brake
 *                                         (input/touch.ts); src/components/touch/ drives it.
 *   engine.gamepad                        game controllers (input/gamepad.ts, layout in
 *                                         input/gamepadMapping.ts); .status is a store of the
 *                                         connected pads, .current the combined reading.
 *   engine.cameras.recentre()             chase camera back behind the aircraft / look ahead again.
 *   engine.cockpit                        the cockpit interior drawn over the world in 'cockpit' view
 *                                         (render/cockpit/CockpitSystem.ts): .state, .alignment().
 *   engine.applySettings(patch)           graphicsQuality, handlingMode, invertPitch, keyBindings,
 *                                         aircraft: applies whichever of them are present.
 *   engine.flight.spec                    AircraftSpec of the current type (flap labels, gear type...).
 *   engine.advance(seconds)               deterministic fast-forward without rendering (tests).
 *   engine.stats                          { fps, frameMs, busyMs }, smoothed (debug readout).
 *   engine.world.quality                  graphics quality in effect (see world/qualityApplier.ts).
 *   engine.aircraft.setVisible(b)         show or hide the exterior model until the next setView (which
 *                                         hides it in 'cockpit' and shows it in 'external'). It is also
 *                                         hidden while a spawn waits for ground data.
 *                                         engine.aircraft.model is the Cesium.Model (null while loading).
 *   engine.setRealtime(b)                 false: frames render but simulated time only moves through
 *                                         advance() (tests); true: normal.
 *   engine.sky                            time of day (world/sky/SkySystem.ts): setRealTime(b),
 *                                         setLocalTime(date, minutes), setInstant(ms), sunElevationDeg;
 *                                         state for the UI in environmentStore.
 *   engine.weather                        weather (world/weather/WeatherSystem.ts): setPreset(id)
 *                                         'clear' | 'scattered' | 'overcast' | 'haze'; wind feeds the
 *                                         flight model.
 *   engine.audio.status                   the sound engine (audio/AudioSystem.ts); volumes and mute
 *                                         come from settingsStore.audio.
 *   engine.multiplayer                    rooms, the other players' aircraft and name tags, chat,
 *                                         "fly to friend" (net/MultiplayerSystem.ts); state for the UI
 *                                         in multiplayerStore.
 *
 * Tests reach all of this through window.__openSkies (e2eHook.ts, only with ?e2e=1).
 *
 * Store writes: flightStore { aircraftId, modelStatus, handlingMode, view, paused, spawn, crash,
 * crashCount, mapOpen, teleportOpen }; worldStore as before. The keys M and T only toggle
 * `mapOpen` / `teleportOpen`; the map and the teleport dialog are React (src/components/search/GoAnywhere.tsx).
 */
import type { KeyBindingOverrides, PressAction } from './input/bindings';
import { NO_E2E, parseE2EFlags, type E2EFlags } from '@/lib/config';
import type { AircraftId, HandlingMode } from '@/sim/types';
import { INITIAL_FLIGHT_STATE, flightStore, type ViewMode } from '@/state/flightStore';
import { settingsStore, updateSettings } from '@/state/settingsStore';
import { INITIAL_WORLD_STATE, worldStore } from '@/state/worldStore';
import { installE2EHook, type OpenSkiesE2E } from './e2eHook';
import {
  FlightSystem,
  defaultSpawn,
  keyboardReferenceSpeedMs,
  type FlightTelemetry,
  type SpawnRequest,
  type SpawnResult,
} from './flight/FlightSystem';
import { ControlState } from './input/controls';
import { DirectInputMixer } from './input/directInput';
import { GamepadInput } from './input/gamepad';
import { KeyboardInput } from './input/keyboard';
import { applyInvertPitch } from './input/pitchInversion';
import { TouchInput } from './input/touch';
import { FIXED_DT, FixedStepLoop, MAX_FRAME_DT } from './loop';
import { AudioSystem } from './audio/AudioSystem';
import { MultiplayerSystem } from './net/MultiplayerSystem';
import { AircraftRenderer } from './render/AircraftRenderer';
import { CameraRig } from './render/CameraRig';
import { CockpitSystem } from './render/cockpit/CockpitSystem';
import { World } from './world/World';
import type { QualityChoice } from './world/quality';
import { SkySystem } from './world/sky/SkySystem';
import { installEnvironmentE2E } from './world/sky/environmentE2E';
import { WeatherSystem } from './world/weather/WeatherSystem';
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

/** Frame timing for the debug readout, smoothed over about a second. */
export interface EngineFrameStats {
  /** Frames per second. */
  fps: number;
  /** Real milliseconds between frames. */
  frameMs: number;
  /** Milliseconds the frame callback spent working (physics, cameras, rendering). */
  busyMs: number;
}

/** Weight of the newest frame in the smoothed frame statistics. */
const STATS_SMOOTHING = 0.05;

export interface EngineOptions {
  /** Element that receives the WebGL canvas; must be laid out with a non-zero size. */
  container: HTMLElement;
  /** Element that receives the attribution line. It must stay visible and unobstructed. */
  creditContainer: HTMLElement;
  /** Element the attribution pop-up covers. Defaults to `container`. */
  creditViewport?: HTMLElement;
  /** Test switches. Defaults to the ones parsed from the page URL (`?e2e=1...`). */
  e2e?: E2EFlags;
  /** Player settings to start with (see `Engine.applySettings`). Missing ones use the defaults. */
  settings?: EngineSettings;
  /** Aborting disposes the engine; `Engine.create` then rejects with the abort reason. */
  signal?: AbortSignal;
}

/** The player settings the engine acts on (a subset of src/state/settingsStore.ts). */
export interface EngineSettings {
  graphicsQuality?: QualityChoice;
  aircraft?: AircraftId;
  handlingMode?: HandlingMode;
  invertPitch?: boolean;
  keyBindings?: KeyBindingOverrides;
}

export interface TeleportOptions {
  /** True heading, degrees. Default: the present heading. */
  headingDeg?: number;
  /** Height above the highest ground nearby, metres. Default 600. */
  aglM?: number;
  /** Default 'air'. */
  mode?: 'air' | 'ground';
}

/**
 * Whether leaving the page should ask for confirmation: only while an aircraft is actually
 * moving, so an accidental Ctrl+W (throttle down + pitch) does not end the flight.
 */
export function shouldConfirmUnload(flight: {
  spawned: boolean;
  crashed: boolean;
  onGround: boolean;
  groundSpeedMs: number;
}): boolean {
  return flight.spawned && !flight.crashed && (!flight.onGround || flight.groundSpeedMs > 1);
}

/** Simulated seconds `advance` runs between checks that the ground ahead is loaded. */
const ADVANCE_CHUNK_S = 1;
/** Collision data is kept loaded this far around the aircraft while fast-forwarding, metres. */
const ADVANCE_GROUND_RADIUS_M = 3_000;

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
  /** The pilot's controls (see the API notes at the top of this file). */
  readonly controls = new ControlState();
  /** Game controllers (input/gamepad.ts): polled every frame, hot-plug, several at once. */
  readonly gamepad: GamepadInput;
  /** The on-screen flight controls' held positions (input/touch.ts; UI in src/components/touch/). */
  readonly touch: TouchInput;
  readonly flight: FlightSystem;
  /** The player's aircraft as drawn in the external view. */
  readonly aircraft: AircraftRenderer;
  readonly cameras: CameraRig;
  /** The cockpit interior (three.js overlay), shown in the 'cockpit' view. */
  readonly cockpit: CockpitSystem;
  /** Clouds, visibility and wind. */
  readonly weather: WeatherSystem;
  /** Time of day and the look of the air. */
  readonly sky: SkySystem;
  /** Engine, wind and warning sounds. */
  readonly audio: AudioSystem;
  /** Rooms, other players, chat (net/MultiplayerSystem.ts). */
  readonly multiplayer: MultiplayerSystem;
  /** The `window.__openSkies` object when the page was opened with `?e2e=1`, else null. */
  readonly e2e: OpenSkiesE2E | null;
  /** Smoothed frame timing (debug readout). Mutated in place every frame. */
  readonly stats: EngineFrameStats = { fps: 0, frameMs: 0, busyMs: 0 };

  private readonly keyboard: KeyboardInput;
  /** Adds up what the touch stick and the gamepads hold (input/directInput.ts). */
  private readonly directInput: DirectInputMixer;
  /** Stops the keyboard listening; null while it is not attached (see `setKeyboardEnabled`). */
  private detachKeyboard: (() => void) | null = null;
  private readonly firstSpawn: SpawnRequest;
  /** False while tests drive the clock themselves with `advance` (see `setRealtime`). */
  private realtime = true;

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

    this.world = new World(this.viewer, { e2e });
    if (options.settings?.graphicsQuality !== undefined) {
      this.world.quality.setChoice(options.settings.graphicsQuality);
    }

    const settings = options.settings ?? {};
    const aircraftId = settings.aircraft ?? INITIAL_FLIGHT_STATE.aircraftId;
    flightStore.setState({ ...INITIAL_FLIGHT_STATE, aircraftId });
    this.flight = new FlightSystem(
      this.world.ground,
      this.controls,
      aircraftId,
      settings.handlingMode ?? INITIAL_FLIGHT_STATE.handlingMode,
    );
    this.keyboard = new KeyboardInput(this.controls, (action) => this.onKeyAction(action));
    this.keyboard.setBindings(settings.keyBindings ?? {});
    this.directInput = new DirectInputMixer(this.controls);
    this.touch = new TouchInput(this.directInput);
    this.gamepad = new GamepadInput({
      mixer: this.directInput,
      controls: this.controls,
      onPress: (action) => this.performAction(action),
    });
    // Invert pitch flips the pitch keys, the controllers' sticks and the on-screen stick alike.
    applyInvertPitch([this.keyboard, this.gamepad, this.touch], settings.invertPitch ?? false);
    this.aircraft = new AircraftRenderer(this.viewer.scene, this.flight);
    this.aircraft.setAircraft(aircraftId);
    this.cameras = new CameraRig(this.viewer.camera, this.viewer.canvas, this.flight, this.world.ground);
    this.cameras.setAircraftRadius(this.aircraft.boundingRadiusM);

    // Producers before consumers; the cameras run last (see EngineSubsystem).
    this.register({
      name: 'input',
      fixedStep: (dt) => {
        this.keyboard.update(dt, {
          iasMs: this.flight.telemetry.iasMs,
          referenceSpeedMs: keyboardReferenceSpeedMs(this.flight.spec),
          handlingMode: this.flight.handlingMode,
        });
        this.touch.step(dt);
        this.gamepad.step(dt);
        this.directInput.apply();
      },
      // Every frame, also while paused: Start on a gamepad must be able to resume.
      frame: () => this.gamepad.poll(),
    });
    this.register(this.flight);
    this.register(this.aircraft);
    this.register(this.cameras);
    // After the cameras: the cockpit is drawn from the eye point and head direction they set.
    this.cockpit = new CockpitSystem({
      viewer: this.viewer,
      flight: this.flight,
      cameras: this.cameras,
      controls: this.controls,
      quality: this.world.quality,
    });
    this.register(this.cockpit);
    // The weather and the sky follow the camera the cameras just placed.
    this.weather = new WeatherSystem({
      world: this.world,
      camera: this.viewer.camera,
      aircraft: this.flight.worldFocus,
      // Tests fly scripted paths in still air; environment.spec.ts switches the wind on.
      windEnabled: !e2e.enabled,
    });
    this.flight.setAirMass(this.weather.airMass);
    this.register(this.weather);
    this.sky = new SkySystem({
      viewer: this.viewer,
      quality: this.world.quality,
      weather: this.weather,
      aircraft: this.flight.worldFocus,
    });
    this.register(this.sky);
    this.audio = new AudioSystem({ flight: this.flight, isPaused: () => this.paused, view: () => this.view });
    this.register(this.audio);
    // Last: it places the other players' name tags with the camera the systems above have set.
    this.multiplayer = new MultiplayerSystem({
      viewer: this.viewer,
      flight: this.flight,
      ground: this.world.ground,
      simTimeS: () => this.simTime,
    });
    this.register(this.multiplayer);

    // Look at the place the first spawn will be while the world decides what it is made of.
    this.firstSpawn = defaultSpawn(e2e.enabled && e2e.world === 'fixture');
    this.flight.stage(this.firstSpawn);
    this.world.setFocus(this.flight.worldFocus);

    this.setKeyboardEnabled(true);
    this.cleanups.push(
      () => this.setKeyboardEnabled(false),
      this.gamepad.attach(window),
      this.cameras.attach(),
      this.flight.onSpawn(() => this.cameras.snap()),
      // The terrain under the aircraft was replaced (open world <-> offline globe): put the
      // aircraft back at the same height above the new ground.
      worldStore.subscribe((state, previous) => {
        if (state.mode !== previous.mode && previous.mode !== null && state.mode !== null) {
          void this.flight.respawnInPlace();
        }
      }),
    );
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const { onGround, groundSpeedMs, crashed } = this.flight.telemetry;
      const spawned = flightStore.getState().spawn.phase === 'ready';
      if (shouldConfirmUnload({ spawned, crashed: crashed !== null, onGround, groundSpeedMs })) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    this.cleanups.push(() => window.removeEventListener('beforeunload', onBeforeUnload));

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
      this.cleanups.push(
        hook.uninstall,
        installEnvironmentE2E(hook.api, {
          viewer: this.viewer,
          sky: this.sky,
          weather: this.weather,
          audio: this.audio,
          modelWindNED: () => this.flight.windNED,
        }),
      );
      this.cleanups.push(this.multiplayer.installE2E(hook.api));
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
      engine.start();
      await engine.world.start();
    } catch (error) {
      engine.dispose();
      throw error;
    }
    options.signal?.throwIfAborted();
    // Not awaited: the UI shows the spawn's progress (flightStore.spawn) once the engine exists.
    void engine.flight.spawn(engine.firstSpawn);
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
    flightStore.setState({ paused });
  }

  togglePause(): void {
    this.setPaused(!this.loop.paused);
  }

  /** Live flight values, mutated in place once per frame (see the API notes at the top of this file). */
  get telemetry(): FlightTelemetry {
    return this.flight.telemetry;
  }

  /** Places the aircraft; see `FlightSystem.spawn`. */
  spawn(request: SpawnRequest): Promise<SpawnResult> {
    return this.flight.spawn(request);
  }

  /** Spawns at a place, in the air and on the present heading unless `options` says otherwise. */
  teleport(latDeg: number, lonDeg: number, options: TeleportOptions = {}): Promise<SpawnResult> {
    return this.flight.spawn({
      latDeg,
      lonDeg,
      headingDeg: options.headingDeg ?? this.flight.telemetry.headingDeg,
      mode: options.mode ?? 'air',
      aglM: options.aglM,
    });
  }

  /** Respawns 600 m above the ground at the present position and heading. */
  reset(): Promise<SpawnResult> {
    return this.flight.reset();
  }

  /** Swaps the aircraft type in place (flight model and 3D model). */
  setAircraft(id: AircraftId): void {
    this.flight.setAircraft(id);
    this.aircraft.setAircraft(id);
    this.cameras.setAircraftRadius(this.aircraft.boundingRadiusM);
    this.cockpit.setAircraft(id);
  }

  get view(): ViewMode {
    return this.cameras.mode;
  }

  /** Switches between the chase camera and the first-person view, at once. */
  setView(view: ViewMode): void {
    this.cameras.setMode(view);
    this.aircraft.setVisible(view === 'external');
    this.cockpit.setActive(view === 'cockpit');
    flightStore.setState({ view });
  }

  toggleView(): void {
    this.setView(this.cameras.mode === 'external' ? 'cockpit' : 'external');
  }

  setHandlingMode(mode: HandlingMode): void {
    this.flight.setHandlingMode(mode);
  }

  /**
   * false while a menu or dialog is open, so typing there cannot fly the aircraft: the keyboard
   * stops listening and every held key is released. true (the default) listens again.
   * The gamepads and the on-screen controls follow the same switch (they let go while off).
   */
  setKeyboardEnabled(enabled: boolean): void {
    this.gamepad.setEnabled(enabled);
    this.touch.setEnabled(enabled);
    if (enabled && this.detachKeyboard === null && !this.isDisposed) {
      this.detachKeyboard = this.keyboard.attach(window);
    } else if (!enabled && this.detachKeyboard !== null) {
      this.detachKeyboard();
      this.detachKeyboard = null;
    }
  }

  get keyboardEnabled(): boolean {
    return this.detachKeyboard !== null;
  }

  /** Applies whichever settings are present in `settings`. */
  applySettings(settings: EngineSettings): void {
    if (settings.graphicsQuality !== undefined) {
      this.world.quality.setChoice(settings.graphicsQuality);
    }
    if (settings.handlingMode !== undefined && settings.handlingMode !== this.flight.handlingMode) {
      this.setHandlingMode(settings.handlingMode);
    }
    if (settings.invertPitch !== undefined) {
      applyInvertPitch([this.keyboard, this.gamepad, this.touch], settings.invertPitch);
    }
    if (settings.keyBindings !== undefined) {
      this.keyboard.setBindings(settings.keyBindings);
    }
    if (settings.aircraft !== undefined && settings.aircraft !== this.flight.aircraftId) {
      this.setAircraft(settings.aircraft);
    }
  }

  /**
   * Fast-forwards the simulation by `seconds` in fixed steps WITHOUT rendering them, as fast as
   * the CPU allows (tests use it so that they do not depend on the frame rate). Between chunks
   * of one simulated second it waits for the collision data around the aircraft, so the result
   * does not depend on download timing either. Does nothing while paused.
   * @returns the simulated seconds actually run.
   */
  async advance(seconds: number): Promise<number> {
    let remaining = Math.max(0, Math.round(seconds / FIXED_DT));
    let done = 0;
    const chunkSteps = Math.round(ADVANCE_CHUNK_S / FIXED_DT);
    while (remaining > 0 && !this.isDisposed && !this.failed && !this.loop.paused) {
      const steps = Math.min(remaining, chunkSteps);
      for (let i = 0; i < steps; i += 1) {
        this.loop.stepOnce(this.runFixedStep);
      }
      remaining -= steps;
      done += steps;
      this.flight.refreshTelemetry();
      const focus = this.flight.worldFocus;
      await this.world.ground.ensureLoaded(focus.latRad, focus.lonRad, ADVANCE_GROUND_RADIUS_M);
    }
    return done * FIXED_DT;
  }

  /**
   * false: frames no longer advance the simulation; only `advance` does (tests take the clock).
   * true (default): normal real-time stepping.
   */
  setRealtime(realtime: boolean): void {
    this.realtime = realtime;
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
    flightStore.setState(INITIAL_FLIGHT_STATE);
  }

  /**
   * Does what a one-shot key does (flaps, gear, view, map, pause...): the on-screen buttons and
   * gamepad buttons call this, so every device behaves the same (e.g. the gear's ground lock).
   */
  performAction(action: PressAction): void {
    this.onKeyAction(action);
  }

  /** One-shot key actions (see src/engine/input/bindings.ts). */
  private onKeyAction(action: PressAction): void {
    switch (action) {
      case 'flapsDown':
        this.controls.stepFlaps(1);
        break;
      case 'flapsUp':
        this.controls.stepFlaps(-1);
        break;
      case 'gear':
        // Like the real lever's ground lock: the gear cannot be raised while the wheels carry the aircraft.
        if (!this.controls.gearDown || !this.flight.telemetry.onGround) {
          this.controls.toggleGear();
        }
        break;
      case 'spoilers':
        this.controls.toggleSpoilers();
        break;
      case 'view':
        this.toggleView();
        break;
      case 'map':
        flightStore.setState((state) => ({ mapOpen: !state.mapOpen }));
        break;
      case 'teleport':
        flightStore.setState((state) => ({ teleportOpen: !state.teleportOpen }));
        break;
      case 'pause':
        this.togglePause();
        break;
      case 'reset':
        void this.reset();
        break;
      case 'debug':
        updateSettings({ showDebug: !settingsStore.getState().showDebug });
        break;
    }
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
      const timing = this.loop.advance(this.realtime ? dtSeconds : 0, this.runFixedStep);
      // With the clock in the tests' hands the latest state is drawn as it is.
      const alpha = this.realtime ? timing.alpha : 1;
      const dtReal = Math.min(Math.max(dtSeconds, 0), MAX_FRAME_DT);
      for (const subsystem of this.subsystems) {
        subsystem.frame?.(dtReal, alpha);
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
    this.updateStats(dtSeconds, this.lastBusySeconds);
    this.rafHandle = requestAnimationFrame(this.onAnimationFrame);
  };

  private readonly runFixedStep = (dt: number): void => {
    for (const subsystem of this.subsystems) {
      subsystem.fixedStep?.(dt);
    }
  };

  private updateStats(frameSeconds: number, busySeconds: number): void {
    if (!(frameSeconds > 0)) {
      return;
    }
    const stats = this.stats;
    const frameMs = Math.min(frameSeconds, 1) * 1000;
    const weight = stats.frameMs === 0 ? 1 : STATS_SMOOTHING;
    stats.frameMs += (frameMs - stats.frameMs) * weight;
    stats.busyMs += (busySeconds * 1000 - stats.busyMs) * weight;
    stats.fps = 1000 / stats.frameMs;
  }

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
