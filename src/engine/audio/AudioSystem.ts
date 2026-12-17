/**
 * The sound of the flight, synthesised with Web Audio (no recorded samples): the engine(s) of
 * the current type (fighters: fan whine, jet roar and the afterburner's roar, crackle and
 * lighting thump), airflow noise rising with airspeed, tyre rumble on the ground, touchdown
 * squeal and thump, and the warnings (stall, terrain "pull up", gear; fighters also over-g and
 * overspeed).
 *
 *   engine.audio.status   { supported, unlocked, state, audible, voices, alert, level, ... }
 *
 * Browsers only let a page make sound after the player has interacted with it, so the
 * AudioContext is created inside the first pointer / key / touch event (never earlier: that
 * would log an autoplay warning). Volumes and mute come from the settings (`audio`), read every
 * frame; the output is gated to silence and the context suspended while muted, while the game is
 * paused and while the page is hidden. `dispose()` closes the context and removes every listener.
 *
 * Signal flow: voices -> group buses (engine / environment / warnings, at master x group volume)
 * -> gate -> limiter -> analyser (for the level readout) -> speakers.
 */
import { settingsStore } from '@/state/settingsStore';
import { AIRCRAFT } from '@/sim/aircraft';
import type { AircraftId } from '@/sim/types';
import type { EngineSubsystem } from '../Engine';
import type { FlightTelemetry } from '../flight/FlightSystem';
import { AlertPlayer } from './alerts';
import {
  ENGINE_SOUND_PROFILES,
  activeWarning,
  alertSoundFor,
  calloutFor,
  engineVoiceParams,
  groupGain,
  isAudible,
  isOverG,
  rollingNoiseParams,
  touchdownStrength,
  windNoiseParams,
  type AlertSoundId,
  type AudioGroup,
  type SoundInputs,
  type WarningId,
} from './params';
import { AfterburningVoice, NoiseVoice, PistonVoice, TurbofanVoice, createNoiseBuffer, glide, playIgnition, playTouchdown } from './voices';

/** What the sound engine reads from the flight. */
export interface AudioFlightSource {
  readonly telemetry: FlightTelemetry;
  /** True while a spawn waits for ground data (the aircraft is held and not shown). */
  readonly spawning: boolean;
}

export interface AudioSystemOptions {
  flight: AudioFlightSource;
  isPaused: () => boolean;
  view: () => 'external' | 'cockpit';
  /** Where the unlock gestures and page visibility come from (default: the global window). */
  window?: Window;
}

export interface AudioStatus {
  /** False when the browser has no Web Audio. */
  supported: boolean;
  /** The AudioContext exists (the player has interacted with the page). */
  unlocked: boolean;
  state: AudioContextState | 'none';
  /** Sound should be heard now (not muted, paused or hidden). */
  audible: boolean;
  muted: boolean;
  /** Ids of the live voices, e.g. ['engine:piston', 'wind', 'rolling']. */
  voices: string[];
  /** The alert sounding, or null. */
  alert: AlertSoundId | null;
  warning: WarningId | null;
  /** RMS level of the output, 0..1 (0 while suspended). */
  level: number;
  /** Gate gain, 0..1. */
  gate: number;
}

/** Seconds of silence before the context is suspended (lets the fade finish). */
const SUSPEND_AFTER_S = 0.35;
/** Seconds after a spawn during which ground contact is not a touchdown. */
const SETTLE_S = 1;
/** How often the output level is measured, seconds. */
const LEVEL_INTERVAL_S = 0.1;
const GESTURES = ['pointerdown', 'keydown', 'touchend', 'mousedown'] as const;

type AudioContextConstructor = new (options?: AudioContextOptions) => AudioContext;

interface Graph {
  context: AudioContext;
  noise: AudioBuffer;
  buses: Record<AudioGroup, GainNode>;
  gate: GainNode;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
  alerts: AlertPlayer;
  wind: NoiseVoice;
  rolling: NoiseVoice;
  engine: { aircraft: AircraftId; voice: PistonVoice | TurbofanVoice | AfterburningVoice } | null;
}

export class AudioSystem implements EngineSubsystem {
  readonly name = 'audio';

  private readonly flight: AudioFlightSource;
  private readonly isPaused: () => boolean;
  private readonly view: () => 'external' | 'cockpit';
  private readonly win: Window | null;
  private readonly Context: AudioContextConstructor | null;
  private graph: Graph | null = null;
  private disposed = false;
  private audible = false;
  private silentFor = 0;
  private suspending = false;
  private resuming = false;
  private level = 0;
  private sinceLevel = 0;
  private warning: WarningId | null = null;
  private wasOnGround = true;
  private afterburnerLit = false;
  private sinkMs = 0;
  private readonly inputs: SoundInputs = {
    engineRpm: 0,
    enginePower: 0,
    tasMs: 0,
    groundSpeedMs: 0,
    onGround: true,
    running: false,
    view: 'external',
  };

  constructor(options: AudioSystemOptions) {
    this.flight = options.flight;
    this.isPaused = options.isPaused;
    this.view = options.view;
    this.win = options.window ?? (typeof window === 'undefined' ? null : window);
    const scope = this.win as { AudioContext?: AudioContextConstructor; webkitAudioContext?: AudioContextConstructor } | null;
    this.Context = scope?.AudioContext ?? scope?.webkitAudioContext ?? null;
    if (this.win !== null && this.Context !== null) {
      for (const type of GESTURES) {
        this.win.addEventListener(type, this.onGesture, { capture: true, passive: true });
      }
      this.win.document.addEventListener('visibilitychange', this.onVisibility);
    }
  }

  get status(): AudioStatus {
    const graph = this.graph;
    const levels = settingsStore.getState().audio;
    const voices: string[] = [];
    if (graph !== null) {
      if (graph.engine !== null) {
        voices.push(graph.engine.voice.id);
      }
      voices.push(graph.wind.id, graph.rolling.id);
    }
    return {
      supported: this.Context !== null,
      unlocked: graph !== null,
      state: graph?.context.state ?? 'none',
      audible: this.audible,
      muted: levels.muted,
      voices,
      alert: graph?.alerts.sound ?? null,
      warning: this.warning,
      level: this.level,
      gate: graph?.gate.gain.value ?? 0,
    };
  }

  frame(dtReal: number): void {
    const graph = this.graph;
    if (graph === null || this.disposed) {
      return;
    }
    const context = graph.context;
    const levels = settingsStore.getState().audio;
    const hidden = this.win?.document.visibilityState === 'hidden';
    const audible = isAudible(levels, this.isPaused(), hidden);
    this.audible = audible;

    for (const group of ['engine', 'environment', 'warnings'] as const) {
      glide(graph.buses[group].gain, groupGain(levels, group), context, 0.05);
    }
    glide(graph.gate.gain, audible ? 1 : 0, context, 0.04);
    this.manageContext(graph, audible, dtReal);
    this.measureLevel(graph, dtReal);

    const telemetry = this.flight.telemetry;
    const spawning = this.flight.spawning;
    const inputs = this.inputs;
    inputs.engineRpm = telemetry.engineRpm;
    inputs.enginePower = telemetry.enginePower;
    inputs.tasMs = spawning ? 0 : telemetry.tasMs;
    inputs.groundSpeedMs = spawning ? 0 : telemetry.groundSpeedMs;
    inputs.onGround = telemetry.onGround;
    inputs.running = telemetry.crashed === null && !spawning;
    inputs.view = this.view();
    inputs.afterburner = telemetry.afterburner;
    inputs.afterburnerFraction = telemetry.afterburnerFraction;

    const engine = this.engineVoice(graph, telemetry.aircraftId);
    const params = engineVoiceParams(ENGINE_SOUND_PROFILES[telemetry.aircraftId], inputs);
    if (engine instanceof PistonVoice) {
      engine.update(params !== null && (params.kind === 'piston' || params.kind === 'diesel') ? params : null);
    } else if (engine instanceof AfterburningVoice) {
      engine.update(params !== null && params.kind === 'afterburning-turbofan' ? params : null);
      // The afterburner lighting: one low thump.
      const lit = inputs.running && telemetry.afterburner === 'lit';
      if (lit && !this.afterburnerLit && graph.context.state === 'running') {
        playIgnition(graph.context, graph.buses.engine, graph.noise, inputs.view === 'cockpit' ? 0.35 : 0.8);
      }
      this.afterburnerLit = lit;
    } else {
      engine.update(params !== null && params.kind === 'turbofan' ? params : null);
    }
    graph.wind.update(windNoiseParams(inputs.tasMs, inputs.view));
    graph.rolling.update(rollingNoiseParams(inputs.onGround && inputs.running, inputs.groundSpeedMs));

    this.touchdown(graph, telemetry, spawning);

    const warning =
      audible && !spawning
        ? activeWarning({
            hazard: telemetry.hazard,
            stallWarning: telemetry.stallWarning,
            onGround: telemetry.onGround,
            crashed: telemetry.crashed !== null,
            ...this.fighterLimits(telemetry),
          })
        : null;
    this.warning = warning;
    const voiceVolume = groupGain(levels, 'warnings');
    graph.alerts.update(
      warning === null ? null : alertSoundFor(telemetry.aircraftId, warning),
      warning === null ? null : calloutFor(telemetry.aircraftId, warning),
      voiceVolume,
    );
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.win !== null) {
      for (const type of GESTURES) {
        this.win.removeEventListener(type, this.onGesture, { capture: true });
      }
      this.win.document.removeEventListener('visibilitychange', this.onVisibility);
    }
    const graph = this.graph;
    this.graph = null;
    if (graph !== null) {
      graph.alerts.dispose();
      graph.engine?.voice.dispose();
      graph.wind.dispose();
      graph.rolling.dispose();
      graph.context.close().catch(() => undefined);
    }
  }

  private readonly onGesture = (): void => {
    if (this.disposed || this.Context === null) {
      return;
    }
    if (this.graph === null) {
      try {
        this.graph = this.createGraph(new this.Context({ latencyHint: 'interactive' }));
      } catch {
        // No audio output device or Web Audio refused: the game runs silent.
        return;
      }
    }
    const graph = this.graph;
    const levels = settingsStore.getState().audio;
    const hidden = this.win?.document.visibilityState === 'hidden';
    if (graph.context.state !== 'running' && isAudible(levels, this.isPaused(), hidden)) {
      this.resume(graph);
    }
  };

  private readonly onVisibility = (): void => {
    const graph = this.graph;
    if (graph !== null && this.win?.document.visibilityState === 'hidden') {
      // Frames stop while hidden: silence now rather than at the next frame.
      graph.gate.gain.cancelScheduledValues(graph.context.currentTime);
      graph.gate.gain.setValueAtTime(0, graph.context.currentTime);
      graph.alerts.stop();
      this.suspend(graph);
    }
  };

  private createGraph(context: AudioContext): Graph {
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    const analyser = context.createAnalyser();
    analyser.fftSize = 1_024;
    const gate = context.createGain();
    gate.gain.value = 0;
    gate.connect(limiter).connect(analyser).connect(context.destination);
    const bus = () => {
      const node = context.createGain();
      node.gain.value = 0;
      node.connect(gate);
      return node;
    };
    const buses: Record<AudioGroup, GainNode> = { engine: bus(), environment: bus(), warnings: bus() };
    const noise = createNoiseBuffer(context);
    return {
      context,
      noise,
      buses,
      gate,
      analyser,
      samples: new Float32Array(analyser.fftSize),
      alerts: new AlertPlayer(context, buses.warnings, noise),
      wind: new NoiseVoice('wind', context, buses.environment, noise, 'bandpass', 0.6),
      rolling: new NoiseVoice('rolling', context, buses.environment, noise, 'lowpass', 0.9),
      engine: null,
    };
  }

  /** The engine voice of the current type (rebuilt when the type changes). */
  private engineVoice(graph: Graph, aircraft: AircraftId): PistonVoice | TurbofanVoice | AfterburningVoice {
    if (graph.engine !== null && graph.engine.aircraft === aircraft) {
      return graph.engine.voice;
    }
    graph.engine?.voice.dispose();
    this.afterburnerLit = false;
    const profile = ENGINE_SOUND_PROFILES[aircraft];
    const voice =
      profile.kind === 'turbofan'
        ? new TurbofanVoice(graph.context, graph.buses.engine, graph.noise, profile)
        : profile.kind === 'afterburning-turbofan'
          ? new AfterburningVoice(graph.context, graph.buses.engine, graph.noise, profile)
          : new PistonVoice(graph.context, graph.buses.engine, graph.noise, profile);
    graph.engine = { aircraft, voice };
    return voice;
  }

  /** Over-g and overspeed, for the fighters only (the civil types keep their warnings as they are). */
  private fighterLimits(telemetry: FlightTelemetry): { overG: boolean; overspeed: boolean } {
    const fighter = AIRCRAFT[telemetry.aircraftId].published.fighter;
    if (fighter === undefined) {
      return { overG: false, overspeed: false };
    }
    return { overG: isOverG(telemetry.gLoad, fighter.gLimitPos, fighter.gLimitNeg), overspeed: telemetry.overspeed };
  }

  private touchdown(graph: Graph, telemetry: FlightTelemetry, spawning: boolean): void {
    const onGround = telemetry.onGround;
    if (!onGround) {
      this.sinkMs = Math.max(-telemetry.verticalSpeedMs, 0);
    } else if (!this.wasOnGround && !spawning && telemetry.crashed === null && telemetry.flightTimeS > SETTLE_S) {
      const strength = touchdownStrength(this.sinkMs);
      if (strength > 0 && graph.context.state === 'running') {
        playTouchdown(graph.context, graph.buses.environment, graph.noise, strength);
      }
    }
    this.wasOnGround = onGround || spawning;
  }

  private manageContext(graph: Graph, audible: boolean, dtReal: number): void {
    const state = graph.context.state;
    if (audible) {
      this.silentFor = 0;
      if (state !== 'running' && state !== 'closed') {
        this.resume(graph);
      }
      return;
    }
    this.silentFor += dtReal;
    if (state === 'running' && this.silentFor >= SUSPEND_AFTER_S) {
      graph.alerts.stop();
      this.suspend(graph);
    }
  }

  private resume(graph: Graph): void {
    if (this.resuming) {
      return;
    }
    this.resuming = true;
    graph.context
      .resume()
      .catch(() => undefined)
      .finally(() => {
        this.resuming = false;
      });
  }

  private suspend(graph: Graph): void {
    if (this.suspending || graph.context.state !== 'running') {
      return;
    }
    this.suspending = true;
    graph.context
      .suspend()
      .catch(() => undefined)
      .finally(() => {
        this.suspending = false;
      });
  }

  private measureLevel(graph: Graph, dtReal: number): void {
    this.sinceLevel += dtReal;
    if (this.sinceLevel < LEVEL_INTERVAL_S) {
      return;
    }
    this.sinceLevel = 0;
    if (graph.context.state !== 'running') {
      this.level = 0;
      return;
    }
    graph.analyser.getFloatTimeDomainData(graph.samples);
    let sum = 0;
    for (const sample of graph.samples) {
      sum += sample * sample;
    }
    this.level = Math.sqrt(sum / graph.samples.length);
  }
}
