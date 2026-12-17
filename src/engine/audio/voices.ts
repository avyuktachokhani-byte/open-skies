/**
 * The Web Audio node graphs that make each sound, all synthesised (no recorded samples).
 * Each voice owns its nodes, takes parameters from params.ts every frame, and releases
 * everything in `dispose()`. AudioSystem.ts decides which voices exist and routes them.
 */
import type {
  AfterburningSoundProfile,
  AfterburningVoiceParams,
  NoiseParams,
  PistonSoundProfile,
  PistonVoiceParams,
  TurbofanSoundProfile,
  TurbofanVoiceParams,
} from './params';

/** Time constant of parameter changes, seconds (smooths frame-rate steps into glides). */
const GLIDE_S = 0.06;

export function glide(param: AudioParam, value: number, context: BaseAudioContext, timeConstant = GLIDE_S): void {
  param.setTargetAtTime(Number.isFinite(value) ? value : 0, context.currentTime, timeConstant);
}

/** Two seconds of white noise, looped by every noise-based voice (each at its own offset). */
export function createNoiseBuffer(context: BaseAudioContext): AudioBuffer {
  const length = Math.round(context.sampleRate * 2);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  // A fixed linear congruential generator: the same noise every session, no Math.random needed.
  let seed = 0x2545f491;
  for (let i = 0; i < length; i += 1) {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    data[i] = seed / 2_147_483_648 - 1;
  }
  return buffer;
}

export function startNoise(context: BaseAudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.start(0, Math.random() * buffer.duration);
  return source;
}

/** Harmonic recipe of a piston exhaust: strong low harmonics, slow roll-off, even ones lifted. */
function pistonWave(context: BaseAudioContext, harsh: boolean): PeriodicWave {
  const count = 32;
  const real = new Float32Array(count + 1);
  const imag = new Float32Array(count + 1);
  for (let k = 1; k <= count; k += 1) {
    const amplitude = (1 / k ** (harsh ? 0.62 : 0.85)) * (k % 2 === 0 ? 1.35 : 1);
    // Fixed pseudo-random phases make the pulse lumpy instead of a clean sawtooth.
    const phase = ((k * 2.399) % (2 * Math.PI)) - Math.PI;
    real[k] = amplitude * Math.cos(phase);
    imag[k] = amplitude * Math.sin(phase);
  }
  return context.createPeriodicWave(real, imag);
}

export interface Voice {
  /** Short name for status / tests, e.g. 'engine:piston'. */
  readonly id: string;
  dispose(): void;
}

/** Disconnects nodes and stops sources, ignoring nodes that were already stopped. */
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

interface PistonEngineNodes {
  pulse: OscillatorNode;
  prop: OscillatorNode;
  chug: OscillatorNode;
  noiseGain: GainNode;
  noiseFilter: BiquadFilterNode;
  tone: BiquadFilterNode;
  gain: GainNode;
  turbo: OscillatorNode;
  turboGain: GainNode;
  /** Pitch factor of this engine (twins are slightly out of sync). */
  detune: number;
}

/** Piston (and diesel) engines: pulse-train exhaust, propeller buzz and chugging combustion noise. */
export class PistonVoice implements Voice {
  readonly id: string;
  private readonly engines: PistonEngineNodes[] = [];
  /** Depth of the firing-rate chop on each engine's combustion noise. */
  private readonly chugDepths: GainNode[] = [];
  private readonly nodes: AudioNode[] = [];

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    noise: AudioBuffer,
    readonly profile: PistonSoundProfile,
  ) {
    this.id = `engine:${profile.kind}`;
    const wave = pistonWave(context, profile.kind === 'diesel');
    for (let index = 0; index < profile.engines; index += 1) {
      const detune = 2 ** ((index * profile.detuneCents) / 1200);
      const gain = context.createGain();
      gain.gain.value = 0;
      const tone = context.createBiquadFilter();
      tone.type = 'lowpass';
      tone.Q.value = 0.7;
      tone.connect(gain);
      gain.connect(destination);

      const pulse = context.createOscillator();
      pulse.setPeriodicWave(wave);
      const pulseGain = context.createGain();
      pulseGain.gain.value = 0.55;
      pulse.connect(pulseGain).connect(tone);

      const prop = context.createOscillator();
      prop.type = 'sawtooth';
      const propGain = context.createGain();
      propGain.gain.value = 0.18;
      prop.connect(propGain).connect(tone);

      // Combustion noise, chopped at the firing rate.
      const noiseSource = startNoise(context, noise);
      const noiseFilter = context.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.Q.value = 0.8;
      const noiseGain = context.createGain();
      noiseGain.gain.value = 0;
      const chug = context.createOscillator();
      chug.type = 'square';
      const chugDepth = context.createGain();
      chugDepth.gain.value = 0;
      chug.connect(chugDepth).connect(noiseGain.gain);
      noiseSource.connect(noiseFilter).connect(noiseGain).connect(tone);

      const turbo = context.createOscillator();
      turbo.type = 'sine';
      const turboGain = context.createGain();
      turboGain.gain.value = 0;
      turbo.connect(turboGain).connect(gain);

      for (const oscillator of [pulse, prop, chug, turbo]) {
        oscillator.start();
      }
      this.engines.push({ pulse, prop, chug, noiseGain, noiseFilter, tone, gain, turbo, turboGain, detune });
      this.nodes.push(gain, tone, pulse, pulseGain, prop, propGain, noiseSource, noiseFilter, noiseGain, chug, chugDepth, turbo, turboGain);
      this.chugDepths.push(chugDepth);
    }
  }

  update(params: PistonVoiceParams | null): void {
    const context = this.context;
    for (const [index, engine] of this.engines.entries()) {
      if (params === null) {
        glide(engine.gain.gain, 0, context, 0.15);
        continue;
      }
      const firing = params.firingHz * engine.detune;
      glide(engine.pulse.frequency, firing, context);
      glide(engine.prop.frequency, params.propHz * engine.detune, context);
      glide(engine.chug.frequency, firing, context);
      glide(engine.noiseFilter.frequency, Math.min(firing * 6, 6_000), context);
      const noiseLevel = params.noiseShare;
      glide(engine.noiseGain.gain, noiseLevel / 2, context);
      glide(this.chugDepths[index].gain, noiseLevel / 2, context);
      glide(engine.tone.frequency, params.brightnessHz, context);
      glide(engine.gain.gain, params.gain / Math.sqrt(this.engines.length), context);
      glide(engine.turbo.frequency, params.turboHz * engine.detune, context);
      glide(engine.turboGain.gain, params.turboGain, context);
    }
  }

  dispose(): void {
    release(this.nodes);
  }
}

interface FanEngineNodes {
  fan: OscillatorNode;
  fanHarmonic: OscillatorNode;
  fanGain: GainNode;
  buzz: OscillatorNode;
  buzzGain: GainNode;
  roarFilter: BiquadFilterNode;
  roarGain: GainNode;
  rumbleGain: GainNode;
  detune: number;
}

/** Turbofans: fan blade-pass whine, buzz-saw at high N1, jet roar and rumble. */
export class TurbofanVoice implements Voice {
  readonly id = 'engine:turbofan';
  private readonly engines: FanEngineNodes[] = [];
  private readonly nodes: AudioNode[] = [];

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    noise: AudioBuffer,
    readonly profile: TurbofanSoundProfile,
  ) {
    for (let index = 0; index < profile.engines; index += 1) {
      const detune = 2 ** ((index * profile.detuneCents) / 1200);
      const fan = context.createOscillator();
      fan.type = 'triangle';
      const fanHarmonic = context.createOscillator();
      fanHarmonic.type = 'sine';
      const harmonicGain = context.createGain();
      harmonicGain.gain.value = 0.35;
      const fanGain = context.createGain();
      fanGain.gain.value = 0;
      fan.connect(fanGain);
      fanHarmonic.connect(harmonicGain).connect(fanGain);
      fanGain.connect(destination);

      const buzz = context.createOscillator();
      buzz.type = 'sawtooth';
      const buzzFilter = context.createBiquadFilter();
      buzzFilter.type = 'bandpass';
      buzzFilter.frequency.value = 700;
      buzzFilter.Q.value = 0.7;
      const buzzGain = context.createGain();
      buzzGain.gain.value = 0;
      buzz.connect(buzzFilter).connect(buzzGain).connect(destination);

      const roarSource = startNoise(context, noise);
      const roarFilter = context.createBiquadFilter();
      roarFilter.type = 'lowpass';
      roarFilter.Q.value = 0.5;
      const roarGain = context.createGain();
      roarGain.gain.value = 0;
      roarSource.connect(roarFilter).connect(roarGain).connect(destination);

      const rumbleSource = startNoise(context, noise);
      const rumbleFilter = context.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.value = 110;
      const rumbleGain = context.createGain();
      rumbleGain.gain.value = 0;
      rumbleSource.connect(rumbleFilter).connect(rumbleGain).connect(destination);

      fan.start();
      fanHarmonic.start();
      buzz.start();
      this.engines.push({ fan, fanHarmonic, fanGain, buzz, buzzGain, roarFilter, roarGain, rumbleGain, detune });
      this.nodes.push(
        fan,
        fanHarmonic,
        harmonicGain,
        fanGain,
        buzz,
        buzzFilter,
        buzzGain,
        roarSource,
        roarFilter,
        roarGain,
        rumbleSource,
        rumbleFilter,
        rumbleGain,
      );
    }
  }

  update(params: TurbofanVoiceParams | null): void {
    const context = this.context;
    const share = 1 / Math.sqrt(this.engines.length);
    for (const engine of this.engines) {
      if (params === null) {
        for (const gain of [engine.fanGain, engine.buzzGain, engine.roarGain, engine.rumbleGain]) {
          glide(gain.gain, 0, context, 0.6);
        }
        continue;
      }
      glide(engine.fan.frequency, params.fanHz * engine.detune, context, 0.12);
      glide(engine.fanHarmonic.frequency, 2 * params.fanHz * engine.detune, context, 0.12);
      glide(engine.buzz.frequency, params.shaftHz * engine.detune, context, 0.12);
      glide(engine.fanGain.gain, params.fanGain * share, context);
      glide(engine.buzzGain.gain, params.buzzGain * share, context);
      glide(engine.roarFilter.frequency, params.roarCutoffHz, context);
      glide(engine.roarGain.gain, params.roarGain * share, context);
      glide(engine.rumbleGain.gain, params.rumbleGain * share, context);
    }
  }

  dispose(): void {
    release(this.nodes);
  }
}

interface ReheatEngineNodes {
  fan: OscillatorNode;
  fanGain: GainNode;
  roarFilter: BiquadFilterNode;
  roarGain: GainNode;
  rumbleGain: GainNode;
  abFilter: BiquadFilterNode;
  abGain: GainNode;
  crackleGain: GainNode;
  detune: number;
}

/**
 * Afterburning turbofans: a thin fan whine over a heavy, low jet roar and rumble; with the
 * afterburner lit, a deep reheat roar and an irregular crackle (noise chopped by two beating
 * low-frequency oscillators) whose levels follow the afterburner fraction.
 */
export class AfterburningVoice implements Voice {
  readonly id = 'engine:afterburning-turbofan';
  private readonly engines: ReheatEngineNodes[] = [];
  private readonly nodes: AudioNode[] = [];

  constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    noise: AudioBuffer,
    readonly profile: AfterburningSoundProfile,
  ) {
    for (let index = 0; index < profile.engines; index += 1) {
      const detune = 2 ** ((index * profile.detuneCents) / 1200);
      const fan = context.createOscillator();
      fan.type = 'triangle';
      const fanGain = context.createGain();
      fanGain.gain.value = 0;
      fan.connect(fanGain).connect(destination);

      const roarSource = startNoise(context, noise);
      const roarFilter = context.createBiquadFilter();
      roarFilter.type = 'lowpass';
      roarFilter.Q.value = 0.6;
      const roarGain = context.createGain();
      roarGain.gain.value = 0;
      roarSource.connect(roarFilter).connect(roarGain).connect(destination);

      const rumbleSource = startNoise(context, noise);
      const rumbleFilter = context.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.value = 90;
      const rumbleGain = context.createGain();
      rumbleGain.gain.value = 0;
      rumbleSource.connect(rumbleFilter).connect(rumbleGain).connect(destination);

      const abSource = startNoise(context, noise);
      const abFilter = context.createBiquadFilter();
      abFilter.type = 'lowpass';
      abFilter.Q.value = 0.9;
      const abGain = context.createGain();
      abGain.gain.value = 0;
      abSource.connect(abFilter).connect(abGain).connect(destination);

      // Crackle: high-passed noise gated by two square waves beating against each other.
      const crackleSource = startNoise(context, noise);
      const crackleFilter = context.createBiquadFilter();
      crackleFilter.type = 'highpass';
      crackleFilter.frequency.value = 1_400;
      const chop = context.createGain();
      chop.gain.value = 0;
      const lfoA = context.createOscillator();
      lfoA.type = 'square';
      lfoA.frequency.value = 11 + index * 1.7;
      const lfoB = context.createOscillator();
      lfoB.type = 'square';
      lfoB.frequency.value = 17.3 + index * 2.3;
      const depthA = context.createGain();
      depthA.gain.value = 0.5;
      const depthB = context.createGain();
      depthB.gain.value = 0.5;
      lfoA.connect(depthA).connect(chop.gain);
      lfoB.connect(depthB).connect(chop.gain);
      const crackleGain = context.createGain();
      crackleGain.gain.value = 0;
      crackleSource.connect(crackleFilter).connect(chop).connect(crackleGain).connect(destination);

      fan.start();
      lfoA.start();
      lfoB.start();
      this.engines.push({ fan, fanGain, roarFilter, roarGain, rumbleGain, abFilter, abGain, crackleGain, detune });
      this.nodes.push(
        fan,
        fanGain,
        roarSource,
        roarFilter,
        roarGain,
        rumbleSource,
        rumbleFilter,
        rumbleGain,
        abSource,
        abFilter,
        abGain,
        crackleSource,
        crackleFilter,
        chop,
        lfoA,
        lfoB,
        depthA,
        depthB,
        crackleGain,
      );
    }
  }

  update(params: AfterburningVoiceParams | null): void {
    const context = this.context;
    const share = 1 / Math.sqrt(this.engines.length);
    for (const engine of this.engines) {
      if (params === null) {
        for (const gain of [engine.fanGain, engine.roarGain, engine.rumbleGain, engine.abGain, engine.crackleGain]) {
          glide(gain.gain, 0, context, 0.6);
        }
        continue;
      }
      glide(engine.fan.frequency, params.fanHz * engine.detune, context, 0.15);
      glide(engine.fanGain.gain, params.fanGain * share, context);
      glide(engine.roarFilter.frequency, params.roarCutoffHz, context);
      glide(engine.roarGain.gain, params.roarGain * share, context);
      glide(engine.rumbleGain.gain, params.rumbleGain * share, context);
      // The reheat comes in fast and leaves fast (fuel on / off).
      glide(engine.abFilter.frequency, params.abCutoffHz, context, 0.1);
      glide(engine.abGain.gain, params.abGain * share, context, 0.08);
      glide(engine.crackleGain.gain, params.crackleGain * share, context, 0.08);
    }
  }

  dispose(): void {
    release(this.nodes);
  }
}

/** One-shot: the low "thump" of an afterburner lighting. */
export function playIgnition(context: BaseAudioContext, destination: AudioNode, noise: AudioBuffer, level: number): void {
  const now = context.currentTime;
  const body = context.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(55, now);
  body.frequency.exponentialRampToValueAtTime(28, now + 0.35);
  const bodyGain = context.createGain();
  bodyGain.gain.setValueAtTime(0, now);
  bodyGain.gain.linearRampToValueAtTime(level, now + 0.012);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
  body.connect(bodyGain).connect(destination);
  const burst = startNoise(context, noise);
  const burstFilter = context.createBiquadFilter();
  burstFilter.type = 'lowpass';
  burstFilter.frequency.value = 420;
  const burstGain = context.createGain();
  burstGain.gain.setValueAtTime(0, now);
  burstGain.gain.linearRampToValueAtTime(level * 0.7, now + 0.01);
  burstGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
  burst.connect(burstFilter).connect(burstGain).connect(destination);
  body.start(now);
  const end = now + 0.6;
  body.stop(end);
  burst.stop(end);
  body.onended = () => release([body, bodyGain, burst, burstFilter, burstGain]);
}

/** Filtered noise with a level and a frequency (wind, tyre rumble). */
export class NoiseVoice implements Voice {
  private readonly source: AudioBufferSourceNode;
  private readonly filter: BiquadFilterNode;
  private readonly gain: GainNode;

  constructor(
    readonly id: string,
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    noise: AudioBuffer,
    type: BiquadFilterType,
    q: number,
  ) {
    this.source = startNoise(context, noise);
    this.filter = context.createBiquadFilter();
    this.filter.type = type;
    this.filter.Q.value = q;
    this.gain = context.createGain();
    this.gain.gain.value = 0;
    this.source.connect(this.filter).connect(this.gain).connect(destination);
  }

  update(params: NoiseParams): void {
    glide(this.filter.frequency, params.frequencyHz, this.context, 0.1);
    glide(this.gain.gain, params.gain, this.context, 0.1);
  }

  dispose(): void {
    release([this.source, this.filter, this.gain]);
  }
}

/** One-shot: tyre squeal and gear thump at touchdown, scaled by `strength` 0..1. */
export function playTouchdown(context: BaseAudioContext, destination: AudioNode, noise: AudioBuffer, strength: number): void {
  const now = context.currentTime;
  const squealSource = startNoise(context, noise);
  const squealFilter = context.createBiquadFilter();
  squealFilter.type = 'bandpass';
  squealFilter.frequency.value = 1_900;
  squealFilter.Q.value = 6;
  const squealGain = context.createGain();
  squealGain.gain.setValueAtTime(0, now);
  squealGain.gain.linearRampToValueAtTime(0.9 * strength, now + 0.01);
  squealGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18 + 0.25 * strength);
  squealSource.connect(squealFilter).connect(squealGain).connect(destination);

  const thump = context.createOscillator();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(70, now);
  thump.frequency.exponentialRampToValueAtTime(35, now + 0.3);
  const thumpGain = context.createGain();
  thumpGain.gain.setValueAtTime(0, now);
  thumpGain.gain.linearRampToValueAtTime(0.8 * strength, now + 0.008);
  thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
  thump.connect(thumpGain).connect(destination);
  thump.start(now);

  const end = now + 0.6;
  squealSource.stop(end);
  thump.stop(end);
  thump.onended = () => release([squealSource, squealFilter, squealGain, thump, thumpGain]);
}
