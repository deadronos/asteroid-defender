/**
 * Procedural sound engine built on the Web Audio API.
 *
 * There are no audio assets: every effect is synthesized from oscillators,
 * filtered noise and gain envelopes. The AudioContext is created lazily by
 * `unlock()`, which callers invoke from a user gesture, so the browser's
 * autoplay policy is respected and nothing starts before the first input.
 */

export type SoundName =
  | "laser"
  | "explosion"
  | "shieldImpact"
  | "lowHealth"
  | "uiPause"
  | "uiResume"
  | "uiClick"
  | "gameOver";

export const SOUND_NAMES: readonly SoundName[] = [
  "laser",
  "explosion",
  "shieldImpact",
  "lowHealth",
  "uiPause",
  "uiResume",
  "uiClick",
  "gameOver",
];

export interface SoundOptions {
  /** Stereo position in [-1, 1]; 0 is centred. */
  pan?: number;
}

interface ToneOptions {
  type: OscillatorType;
  startFrequency: number;
  endFrequency: number;
  duration: number;
  gain: number;
  pan: number;
  delay?: number;
}

interface NoiseOptions {
  duration: number;
  gain: number;
  pan: number;
  startFrequency: number;
  endFrequency: number;
}

interface AmbientDrone {
  output: GainNode;
  oscillators: OscillatorNode[];
}

type AudioContextFactory = () => AudioContext | null;

const DEFAULT_VOLUME = 0.7;
const AMBIENT_LEVEL = 0.05;

function defaultContextFactory(): AudioContext | null {
  if (typeof window === "undefined") return null;

  const AudioContextConstructor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  return AudioContextConstructor ? new AudioContextConstructor() : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambient: AmbientDrone | null = null;
  private muted = false;
  private volume = DEFAULT_VOLUME;

  constructor(private readonly createContext: AudioContextFactory = defaultContextFactory) {}

  /** Creates (or resumes) the AudioContext. Call from a user gesture. */
  unlock(): void {
    if (!this.context) {
      this.context = this.createContext();
      if (!this.context) return;

      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.context.destination);
    }

    if (this.context.state === "suspended") {
      void this.context.resume();
    }
  }

  isUnlocked(): boolean {
    return this.context !== null;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;

    if (this.master && this.context) {
      this.master.gain.setValueAtTime(muted ? 0 : this.volume, this.context.currentTime);
    }
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);

    if (this.master && this.context && !this.muted) {
      this.master.gain.setValueAtTime(this.volume, this.context.currentTime);
    }
  }

  play(name: SoundName, options: SoundOptions = {}): void {
    if (!this.context || !this.master || this.muted) return;

    const context = this.context;
    const pan = clamp(options.pan ?? 0, -1, 1);

    switch (name) {
      case "laser":
        this.playTone(context, {
          type: "square",
          startFrequency: 1400,
          endFrequency: 320,
          duration: 0.09,
          gain: 0.06,
          pan,
        });
        break;
      case "explosion":
        this.playNoise(context, {
          duration: 0.5,
          gain: 0.22,
          pan,
          startFrequency: 1200,
          endFrequency: 90,
        });
        this.playTone(context, {
          type: "sine",
          startFrequency: 130,
          endFrequency: 40,
          duration: 0.45,
          gain: 0.25,
          pan,
        });
        break;
      case "shieldImpact":
        this.playTone(context, {
          type: "sine",
          startFrequency: 180,
          endFrequency: 55,
          duration: 0.3,
          gain: 0.3,
          pan,
        });
        this.playNoise(context, {
          duration: 0.18,
          gain: 0.12,
          pan,
          startFrequency: 600,
          endFrequency: 140,
        });
        break;
      case "lowHealth":
        this.playTone(context, {
          type: "square",
          startFrequency: 880,
          endFrequency: 880,
          duration: 0.09,
          gain: 0.07,
          pan: 0,
        });
        this.playTone(context, {
          type: "square",
          startFrequency: 660,
          endFrequency: 660,
          duration: 0.09,
          gain: 0.07,
          pan: 0,
          delay: 0.16,
        });
        break;
      case "uiPause":
        this.playTone(context, {
          type: "sine",
          startFrequency: 520,
          endFrequency: 260,
          duration: 0.14,
          gain: 0.08,
          pan: 0,
        });
        break;
      case "uiResume":
        this.playTone(context, {
          type: "sine",
          startFrequency: 260,
          endFrequency: 520,
          duration: 0.14,
          gain: 0.08,
          pan: 0,
        });
        break;
      case "uiClick":
        this.playTone(context, {
          type: "square",
          startFrequency: 900,
          endFrequency: 700,
          duration: 0.04,
          gain: 0.04,
          pan: 0,
        });
        break;
      case "gameOver":
        this.playTone(context, {
          type: "sawtooth",
          startFrequency: 220,
          endFrequency: 55,
          duration: 1.1,
          gain: 0.18,
          pan: 0,
        });
        this.playNoise(context, {
          duration: 0.9,
          gain: 0.14,
          pan: 0,
          startFrequency: 500,
          endFrequency: 60,
        });
        break;
    }
  }

  /** Starts the low ambient drone; a no-op until unlocked, while muted, or if already running. */
  startAmbient(): void {
    if (!this.context || !this.master || this.ambient || this.muted) return;

    const context = this.context;
    const now = context.currentTime;

    const output = context.createGain();
    output.gain.setValueAtTime(0.0001, now);
    output.gain.linearRampToValueAtTime(AMBIENT_LEVEL, now + 2.5);
    output.connect(this.master);

    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(140, now);

    const low = context.createOscillator();
    low.type = "sine";
    low.frequency.setValueAtTime(55, now);

    const fifth = context.createOscillator();
    fifth.type = "triangle";
    fifth.frequency.setValueAtTime(82.5, now);
    fifth.detune.setValueAtTime(5, now);

    const shimmer = context.createOscillator();
    shimmer.type = "sine";
    shimmer.frequency.setValueAtTime(164.8, now);
    const shimmerGain = context.createGain();
    shimmerGain.gain.setValueAtTime(0.25, now);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(filter);

    // A slow LFO on the filter cutoff keeps the drone from sounding static.
    const lfo = context.createOscillator();
    lfo.frequency.setValueAtTime(0.07, now);
    const lfoGain = context.createGain();
    lfoGain.gain.setValueAtTime(45, now);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    low.connect(filter);
    fifth.connect(filter);
    filter.connect(output);

    const oscillators = [low, fifth, shimmer, lfo];
    for (const oscillator of oscillators) {
      oscillator.start(now);
    }

    this.ambient = { output, oscillators };
  }

  /** Fades out and stops the ambient drone, if it is running. */
  stopAmbient(): void {
    if (!this.ambient || !this.context) return;

    const context = this.context;
    const now = context.currentTime;
    const { output, oscillators } = this.ambient;
    this.ambient = null;

    output.gain.cancelScheduledValues(now);
    output.gain.setValueAtTime(output.gain.value, now);
    output.gain.linearRampToValueAtTime(0.0001, now + 0.5);

    for (const oscillator of oscillators) {
      oscillator.stop(now + 0.6);
    }
  }

  private playTone(context: AudioContext, options: ToneOptions): void {
    const now = context.currentTime + (options.delay ?? 0);
    const duration = Math.max(options.duration, 0.01);

    const oscillator = context.createOscillator();
    oscillator.type = options.type;
    oscillator.frequency.setValueAtTime(Math.max(options.startFrequency, 1), now);
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(options.endFrequency, 1),
      now + duration,
    );

    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(Math.max(options.gain, 0.0001), now + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    oscillator.connect(envelope);
    this.connectToMaster(context, envelope, options.pan);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.05);
  }

  private playNoise(context: AudioContext, options: NoiseOptions): void {
    const now = context.currentTime;
    const duration = Math.max(options.duration, 0.01);

    const source = context.createBufferSource();
    source.buffer = this.getNoiseBuffer(context);

    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.max(options.startFrequency, 1), now);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(options.endFrequency, 1),
      now + duration,
    );

    const envelope = context.createGain();
    envelope.gain.setValueAtTime(Math.max(options.gain, 0.0001), now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(envelope);
    this.connectToMaster(context, envelope, options.pan);

    source.start(now);
    source.stop(now + duration + 0.05);
  }

  private connectToMaster(context: AudioContext, source: AudioNode, pan: number): void {
    if (!this.master) return;

    if (pan === 0) {
      source.connect(this.master);
      return;
    }

    const panner = context.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -1, 1), context.currentTime);
    source.connect(panner);
    panner.connect(this.master);
  }

  private getNoiseBuffer(context: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;

    const length = Math.max(1, Math.floor(context.sampleRate * 0.5));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);

    for (let index = 0; index < data.length; index += 1) {
      data[index] = Math.random() * 2 - 1;
    }

    this.noiseBuffer = buffer;
    return buffer;
  }
}

let sharedEngine: AudioEngine | null = null;

/** The engine used by the game. Tests construct their own `AudioEngine`. */
export function getAudioEngine(): AudioEngine {
  sharedEngine ??= new AudioEngine();
  return sharedEngine;
}
