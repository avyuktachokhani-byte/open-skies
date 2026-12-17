/**
 * Warning sounds: the stall warning of each type (Cessna reed horn, Diamond electric horn,
 * Airbus "cricket", Boeing stick shaker, the fighters' warbling low-speed tone), the GPWS
 * "whoop whoop", the terrain caution tone, the gear horn and the fighters' over-g beeper and
 * overspeed two-tone, all synthesised. Spoken callouts ("PULL UP") use the browser's speech
 * synthesis where it exists; the tones never depend on it.
 *
 * One alert sounds at a time (the caller picks it by priority). Its nodes are built when it
 * starts and released when it stops; patterned alerts are scheduled a cycle ahead on the audio
 * clock, so they keep exact rhythm whatever the frame rate.
 */
import type { AlertSoundId } from './params';
import { startNoise } from './voices';

/** How far ahead of the audio clock the next cycle of a pattern is scheduled, seconds. */
const LOOKAHEAD_S = 0.15;
/** Minimum time between two spoken callouts, seconds. */
const CALLOUT_INTERVAL_S = 2.6;

interface AlertNodes {
  /** Everything to stop and disconnect when the alert ends. */
  nodes: AudioNode[];
  /** The alert's on/off gain. */
  gate: GainNode;
  /** Pattern period, seconds; null for a steady sound. */
  periodS: number | null;
  /** Schedules one period starting at t0 (patterned alerts). */
  cycle(t0: number): void;
  /** Level while on. */
  level: number;
}

function oscillator(context: BaseAudioContext, type: OscillatorType, frequency: number): OscillatorNode {
  const node = context.createOscillator();
  node.type = type;
  node.frequency.value = frequency;
  node.start();
  return node;
}

function gain(context: BaseAudioContext, value: number): GainNode {
  const node = context.createGain();
  node.gain.value = value;
  return node;
}

function filter(context: BaseAudioContext, type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
  const node = context.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  return node;
}

/** A carrier amplitude-modulated by a square wave: `rate` pulses per second, fully on/off. */
function chopped(context: BaseAudioContext, source: AudioNode, rate: number, into: AudioNode, nodes: AudioNode[]): void {
  const am = gain(context, 0.5);
  const lfo = oscillator(context, 'square', rate);
  const depth = gain(context, 0.5);
  lfo.connect(depth).connect(am.gain);
  source.connect(am).connect(into);
  nodes.push(am, lfo, depth);
}

function on(param: AudioParam, level: number, from: number, to: number): void {
  param.setValueAtTime(0, from);
  param.linearRampToValueAtTime(level, from + 0.008);
  param.setValueAtTime(level, Math.max(to - 0.012, from + 0.008));
  param.linearRampToValueAtTime(0, to);
}

function build(context: BaseAudioContext, noise: AudioBuffer, id: AlertSoundId): AlertNodes {
  const gate = gain(context, 0);
  const nodes: AudioNode[] = [gate];
  const steady = (level: number): AlertNodes => ({ nodes, gate, periodS: null, cycle: () => undefined, level });
  switch (id) {
    case 'reed-horn': {
      // A reed blown by the airflow at the wing root: a reedy, slightly beating squeal near 1.7 kHz.
      const shape = filter(context, 'bandpass', 1_700, 2.5);
      const a = oscillator(context, 'sawtooth', 1_652);
      const b = oscillator(context, 'sawtooth', 1_667);
      a.connect(shape);
      b.connect(shape);
      shape.connect(gate);
      nodes.push(shape, a, b);
      return steady(0.5);
    }
    case 'electric-horn': {
      const shape = filter(context, 'lowpass', 2_400, 0.8);
      const tone = oscillator(context, 'square', 960);
      tone.connect(shape).connect(gate);
      nodes.push(shape, tone);
      return steady(0.22);
    }
    case 'stick-shaker': {
      // The control column's eccentric motor: a heavy rattle at about 20 Hz.
      const source = startNoise(context, noise);
      const body = filter(context, 'lowpass', 260, 1.2);
      source.connect(body);
      chopped(context, body, 21, gate, nodes);
      const thud = oscillator(context, 'triangle', 42);
      chopped(context, thud, 21, gate, nodes);
      nodes.push(source, body, thud);
      return steady(1.2);
    }
    case 'cricket': {
      // Airbus stall "cricket": bursts of fast clicks near 3.5 kHz.
      const tone = oscillator(context, 'sine', 3_500);
      chopped(context, tone, 30, gate, nodes);
      nodes.push(tone);
      return {
        nodes,
        gate,
        periodS: 1.6,
        level: 0.3,
        cycle: (t0) => on(gate.gain, 0.3, t0, t0 + 0.7),
      };
    }
    case 'whoop': {
      // GPWS "whoop whoop" (then the voice says "pull up").
      const tone = oscillator(context, 'triangle', 400);
      tone.connect(gate);
      nodes.push(tone);
      return {
        nodes,
        gate,
        periodS: 2,
        level: 0.4,
        cycle: (t0) => {
          for (const start of [t0, t0 + 0.45]) {
            tone.frequency.setValueAtTime(380, start);
            tone.frequency.exponentialRampToValueAtTime(1_150, start + 0.34);
            on(gate.gain, 0.4, start, start + 0.36);
          }
        },
      };
    }
    case 'caution': {
      // Two-tone caution chime.
      const shape = filter(context, 'lowpass', 3_000, 0.7);
      const tone = oscillator(context, 'triangle', 1_000);
      tone.connect(shape).connect(gate);
      nodes.push(shape, tone);
      return {
        nodes,
        gate,
        periodS: 1.5,
        level: 0.35,
        cycle: (t0) => {
          tone.frequency.setValueAtTime(1_046, t0);
          tone.frequency.setValueAtTime(784, t0 + 0.22);
          on(gate.gain, 0.35, t0, t0 + 0.44);
        },
      };
    }
    case 'warble': {
      // Fighter low-speed / angle-of-attack warning: a tone warbling between two pitches.
      const shape = filter(context, 'lowpass', 2_600, 0.7);
      const tone = oscillator(context, 'square', 800);
      const lfo = oscillator(context, 'square', 6);
      const depth = gain(context, 200);
      lfo.connect(depth).connect(tone.frequency);
      tone.connect(shape).connect(gate);
      nodes.push(shape, tone, lfo, depth);
      return steady(0.2);
    }
    case 'over-g-beeper': {
      // Over-g: fast high beeps.
      const shape = filter(context, 'lowpass', 3_200, 0.7);
      const tone = oscillator(context, 'square', 1_400);
      tone.connect(shape);
      chopped(context, shape, 8, gate, nodes);
      nodes.push(shape, tone);
      return steady(0.2);
    }
    case 'overspeed-tone': {
      // Overspeed: a high / low two-tone, steady while the limit is exceeded.
      const shape = filter(context, 'lowpass', 3_000, 0.7);
      const tone = oscillator(context, 'triangle', 1_200);
      tone.connect(shape).connect(gate);
      nodes.push(shape, tone);
      return {
        nodes,
        gate,
        periodS: 0.5,
        level: 0.3,
        cycle: (t0) => {
          tone.frequency.setValueAtTime(1_250, t0);
          tone.frequency.setValueAtTime(950, t0 + 0.25);
          on(gate.gain, 0.3, t0, t0 + 0.5);
        },
      };
    }
    case 'gear-horn': {
      const shape = filter(context, 'lowpass', 1_600, 0.8);
      const tone = oscillator(context, 'square', 520);
      tone.connect(shape).connect(gate);
      nodes.push(shape, tone);
      return {
        nodes,
        gate,
        periodS: 0.8,
        level: 0.22,
        cycle: (t0) => on(gate.gain, 0.22, t0, t0 + 0.45),
      };
    }
  }
}

function release(nodes: AudioNode[]): void {
  for (const node of nodes) {
    if (node instanceof AudioScheduledSourceNode) {
      try {
        node.stop();
      } catch {
        // Already stopped.
      }
    }
    node.disconnect();
  }
}

/** The browser's speech synthesis, when it has one. */
function speech(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
}

export class AlertPlayer {
  private current: { id: AlertSoundId; callout: string | null; alert: AlertNodes; nextCycle: number } | null = null;
  private lastCalloutAt = -Infinity;
  private spoke = false;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly destination: AudioNode,
    private readonly noise: AudioBuffer,
  ) {}

  /** The alert sounding now, or null. */
  get sound(): AlertSoundId | null {
    return this.current?.id ?? null;
  }

  /**
   * Sets the alert that should sound (null = none) and keeps its pattern scheduled; call once a
   * frame. `voiceVolume` 0..1 is the level of the spoken callout (0 = do not speak).
   */
  update(id: AlertSoundId | null, callout: string | null, voiceVolume: number): void {
    if (this.current !== null && (id === null || this.current.id !== id)) {
      this.stop();
    }
    if (id === null) {
      return;
    }
    const now = this.context.currentTime;
    if (this.current === null) {
      const alert = build(this.context, this.noise, id);
      alert.gate.connect(this.destination);
      if (alert.periodS === null) {
        alert.gate.gain.setTargetAtTime(alert.level, now, 0.01);
      }
      this.current = { id, callout, alert, nextCycle: now + 0.02 };
    }
    const current = this.current;
    const period = current.alert.periodS;
    if (period !== null) {
      if (current.nextCycle < now) {
        current.nextCycle = now + 0.02;
      }
      while (current.nextCycle < now + LOOKAHEAD_S) {
        current.alert.cycle(current.nextCycle);
        current.nextCycle += period;
      }
    }
    if (callout !== null && voiceVolume > 0) {
      this.speak(callout, voiceVolume, now);
    }
  }

  /** Silences the alert and any callout being spoken. */
  stop(): void {
    const current = this.current;
    this.current = null;
    if (current !== null) {
      const now = this.context.currentTime;
      const gate = current.alert.gate.gain;
      gate.cancelScheduledValues(now);
      gate.setTargetAtTime(0, now, 0.01);
      const nodes = current.alert.nodes;
      // Let the gate fade before the nodes are released.
      const timer = this.context.createConstantSource();
      timer.onended = () => {
        timer.disconnect();
        release(nodes);
      };
      timer.start(now);
      timer.stop(now + 0.08);
    }
    this.silenceSpeech();
  }

  dispose(): void {
    const current = this.current;
    this.current = null;
    if (current !== null) {
      release(current.alert.nodes);
    }
    this.silenceSpeech();
  }

  private speak(text: string, volume: number, now: number): void {
    const synth = speech();
    if (synth === null || synth.speaking || now - this.lastCalloutAt < CALLOUT_INTERVAL_S) {
      return;
    }
    this.lastCalloutAt = now;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = 1.1;
    utterance.volume = Math.min(Math.max(volume, 0), 1);
    synth.speak(utterance);
    this.spoke = true;
  }

  private silenceSpeech(): void {
    const synth = speech();
    if (this.spoke && synth !== null) {
      synth.cancel();
    }
    this.spoke = false;
    this.lastCalloutAt = -Infinity;
  }
}
