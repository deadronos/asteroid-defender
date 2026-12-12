import { describe, expect, it, vi } from "vite-plus/test";
import { AudioEngine, SOUND_NAMES } from "./engine";

class FakeAudioParam {
  value = 0;

  setValueAtTime(value: number) {
    this.value = value;
    return this;
  }

  linearRampToValueAtTime(value: number) {
    this.value = value;
    return this;
  }

  exponentialRampToValueAtTime(value: number) {
    this.value = value;
    return this;
  }

  cancelScheduledValues() {
    return this;
  }
}

class FakeNode {
  connect = vi.fn();
  disconnect = vi.fn();
}

class FakeGain extends FakeNode {
  gain = new FakeAudioParam();
}

class FakeOscillator extends FakeNode {
  type: OscillatorType = "sine";
  frequency = new FakeAudioParam();
  detune = new FakeAudioParam();
  start = vi.fn();
  stop = vi.fn();
}

class FakeFilter extends FakeNode {
  type: BiquadFilterType = "lowpass";
  frequency = new FakeAudioParam();
}

class FakeBufferSource extends FakeNode {
  buffer: AudioBuffer | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class FakePanner extends FakeNode {
  pan = new FakeAudioParam();
}

class FakeAudioContext {
  state: AudioContextState = "running";
  currentTime = 0;
  sampleRate = 48_000;
  destination = new FakeNode();
  oscillators: FakeOscillator[] = [];
  bufferSources: FakeBufferSource[] = [];
  gains: FakeGain[] = [];
  resume = vi.fn(async () => {});

  createGain() {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }

  createOscillator() {
    const node = new FakeOscillator();
    this.oscillators.push(node);
    return node;
  }

  createBiquadFilter() {
    return new FakeFilter();
  }

  createBufferSource() {
    const node = new FakeBufferSource();
    this.bufferSources.push(node);
    return node;
  }

  createStereoPanner() {
    return new FakePanner();
  }

  createBuffer(_channels: number, length: number) {
    return {
      getChannelData: () => new Float32Array(length),
    } as unknown as AudioBuffer;
  }
}

function createEngine() {
  const context = new FakeAudioContext();
  const factory = vi.fn(() => context as unknown as AudioContext);
  return { engine: new AudioEngine(factory), context, factory };
}

describe("AudioEngine", () => {
  it("does not create an AudioContext before a user gesture", () => {
    const { engine, context, factory } = createEngine();

    engine.play("laser");

    expect(factory).not.toHaveBeenCalled();
    expect(engine.isUnlocked()).toBe(false);
    expect(context.oscillators).toHaveLength(0);

    engine.unlock();

    expect(factory).toHaveBeenCalledTimes(1);
    expect(engine.isUnlocked()).toBe(true);

    engine.play("laser");

    expect(context.oscillators.length).toBeGreaterThan(0);
  });

  it("reuses the AudioContext across unlocks", () => {
    const { engine, factory } = createEngine();

    engine.unlock();
    engine.unlock();

    expect(factory).toHaveBeenCalledTimes(1);
  });

  it("creates nodes for every sound", () => {
    const { engine, context } = createEngine();
    engine.unlock();

    for (const name of SOUND_NAMES) {
      const before = context.oscillators.length + context.bufferSources.length;
      engine.play(name);
      const after = context.oscillators.length + context.bufferSources.length;

      expect(after, name).toBeGreaterThan(before);
    }
  });

  it("suppresses sounds while muted and restores them after unmuting", () => {
    const { engine, context } = createEngine();
    engine.unlock();
    const master = context.gains[0];

    engine.setMuted(true);

    expect(engine.isMuted()).toBe(true);
    expect(master.gain.value).toBe(0);

    engine.play("explosion");

    expect(context.oscillators).toHaveLength(0);
    expect(context.bufferSources).toHaveLength(0);

    engine.setMuted(false);
    engine.play("explosion");

    expect(context.oscillators.length).toBeGreaterThan(0);
    expect(context.bufferSources.length).toBeGreaterThan(0);
  });

  it("applies the master volume unless muted", () => {
    const { engine, context } = createEngine();
    engine.unlock();
    const master = context.gains[0];

    engine.setVolume(0.25);
    expect(master.gain.value).toBe(0.25);

    engine.setMuted(true);
    expect(master.gain.value).toBe(0);

    engine.setMuted(false);
    expect(master.gain.value).toBe(0.25);
  });

  it("runs a single ambient drone and stops it on request", () => {
    const { engine, context } = createEngine();
    engine.unlock();

    engine.startAmbient();
    const droneOscillators = context.oscillators.length;

    expect(droneOscillators).toBeGreaterThan(0);

    engine.startAmbient();
    expect(context.oscillators).toHaveLength(droneOscillators);

    engine.stopAmbient();

    for (const oscillator of context.oscillators) {
      expect(oscillator.stop).toHaveBeenCalled();
    }
  });

  it("does not start the ambient drone while muted", () => {
    const { engine, context } = createEngine();
    engine.unlock();
    engine.setMuted(true);

    engine.startAmbient();

    expect(context.oscillators).toHaveLength(0);
  });
});
