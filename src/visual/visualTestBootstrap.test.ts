// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const realRandom = Math.random;
const realPerformanceNow = performance.now.bind(performance);
const realDateNow = Date.now;
const realSetTimeout = window.setTimeout;
const realClearTimeout = window.clearTimeout;
const realRequestAnimationFrame = window.requestAnimationFrame;

afterEach(() => {
  Math.random = realRandom;
  performance.now = realPerformanceNow;
  Date.now = realDateNow;
  window.setTimeout = realSetTimeout;
  window.clearTimeout = realClearTimeout;
  window.requestAnimationFrame = realRequestAnimationFrame;
  window.history.replaceState(null, "", "/");
  document.head.querySelectorAll("style[data-visual-test]").forEach((style) => style.remove());
  vi.resetModules();
});

/** Fresh module state per test: `config` and `visualClock` are module-level. */
async function bootstrap(query: string) {
  window.history.replaceState(null, "", `/?visual=1&${query}`);
  const pending: FrameRequestCallback[] = [];
  window.requestAnimationFrame = (callback) => {
    pending.push(callback);
    return pending.length;
  };

  const mod = await import("./visualTestMode");
  const config = mod.bootstrapVisualTestMode();

  /** Runs every callback registered for one browser tick. */
  const tick = (timestamp: number) => {
    const callbacks = pending.splice(0);
    for (const callback of callbacks) {
      callback(timestamp);
    }
  };

  const schedule = () => window.requestAnimationFrame(() => {});
  return { mod, config, tick, schedule };
}

describe("bootstrapVisualTestMode", () => {
  it("pins the quality tier", async () => {
    const { mod, config } = await bootstrap("scene=playing&quality=full&frames=3");

    expect(config?.quality).toBe("full");
    expect(mod.getVisualTestProfile(false)).toEqual({ effectsQuality: "full", dpr: 1.25 });
    expect(mod.getVisualTestProfile(true)).toEqual({ effectsQuality: "reduced", dpr: 0.75 });
  });

  it("seeds Math.random deterministically", async () => {
    const { mod } = await bootstrap("scene=menu&seed=42&frames=3");
    const expected = mod.createSeededRandom(42);

    for (let i = 0; i < 5; i++) {
      expect(Math.random()).toBe(expected());
    }
  });

  it("advances exactly one fixed frame per browser tick once started", async () => {
    const { mod, tick, schedule } = await bootstrap("scene=menu&frames=3");

    // Before __VISUAL_START__, ticks do not advance time.
    schedule();
    tick(1);
    expect(performance.now()).toBe(0);

    window.__VISUAL_START__?.();
    mod.beginVisualTestClock();

    // Two rAF callbacks in one tick still advance time only once.
    schedule();
    schedule();
    tick(2);
    expect(performance.now()).toBeCloseTo(1000 / 60);
    expect(window.__VISUAL_READY__).toBe(false);

    schedule();
    tick(3);
    expect(performance.now()).toBeCloseTo(2000 / 60);
    expect(window.__VISUAL_READY__).toBe(false);

    schedule();
    tick(4);
    expect(performance.now()).toBeCloseTo(3000 / 60);
    expect(window.__VISUAL_READY__).toBe(true);

    // The clock holds after the budget is spent.
    schedule();
    tick(5);
    expect(performance.now()).toBeCloseTo(3000 / 60);
  });

  it("runs setTimeout callbacks off the virtual clock once running", async () => {
    const { mod, tick, schedule } = await bootstrap("scene=menu&frames=10");
    const calls: string[] = [];

    window.__VISUAL_START__?.();
    mod.beginVisualTestClock();
    schedule();
    tick(1);

    setTimeout(() => calls.push("late"), 20);
    setTimeout(() => calls.push("early"), 10);

    schedule();
    tick(2);
    expect(calls).toEqual(["early"]);

    schedule();
    tick(3);
    expect(calls).toEqual(["early", "late"]);
  });
});
