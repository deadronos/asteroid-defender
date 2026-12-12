/**
 * Dev-only visual baseline mode, enabled with `?visual=1`.
 *
 * The Playwright harness in `tools/visual/visualBaseline.mjs` needs the same
 * pixels twice, but the scene animates on a wall clock, physics runs on frame
 * deltas, and the background draws from `Math.random()`. This module replaces
 * those three sources with deterministic ones:
 *
 * - `Math.random` becomes a seeded PRNG (background stars, dust, streaks).
 * - `performance.now` and `Date.now` are driven by a fixed 60 Hz clock.
 * - `setTimeout` runs off that clock too, so HUD and telemetry timers fire on
 *   the same frame every run.
 *
 * The clock stands still until the harness calls `window.__VISUAL_START__` and
 * `VisualTestDriver` asks it to begin (after the pool is mounted), so lazy
 * chunks and effect timing cannot consume the frame budget. It then freezes
 * after `frames` frames, so the screenshot always sees the same state.
 *
 * Params: `visual=1&scene=menu|playing&quality=full|reduced|off&camera=static|
 * cinematic&asteroids=<n>&frames=<n>&seed=<n>`.
 *
 * The mode is inert in production: `import.meta.env.DEV` is false, so
 * `bootstrapVisualTestMode` returns before touching anything.
 */

import { markTelemetry, getDevTelemetryStore } from "../telemetry/runtime";
import useGameStore, { type CameraMode } from "../store/gameStore";
import { seedRandom } from "../utils/rng";
import {
  createVisualProfile,
  type EffectsQuality,
  type VisualProfile,
} from "../utils/visualQuality";
import type { AsteroidType } from "../ecs/world";

export type VisualTestScene = "menu" | "playing";

export interface VisualTestConfig {
  scene: VisualTestScene;
  quality: EffectsQuality;
  camera: CameraMode;
  asteroids: number;
  frames: number;
  seed: number;
}

const DEFAULT_SEED = 177;
const DEFAULT_FRAMES = 120;
const ASTEROID_TYPES: AsteroidType[] = ["swarmer", "tank", "splitter"];
const FRAME_MS = 1000 / 60;
const FIXED_EPOCH_MS = 1_700_000_000_000;

let config: VisualTestConfig | null = null;
let visualClock: { begin: () => void } | null = null;
let sceneRevision = 0;
const sceneRevisionListeners = new Set<() => void>();
const mountedSceneParts = new Set<string>();
let mountedBackgroundRevision = -1;

function parseCount(params: URLSearchParams, name: string, fallback: number): number {
  const raw = params.get(name);
  if (raw === null || raw.trim() === "") {
    return fallback;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

/** Pure URL parsing, split out so the harness contract is unit-testable. */
export function parseVisualTestConfig(search: string): VisualTestConfig | null {
  const params = new URLSearchParams(search);
  if (params.get("visual") !== "1") {
    return null;
  }

  const scene: VisualTestScene = params.get("scene") === "playing" ? "playing" : "menu";
  const qualityParam = params.get("quality");
  const quality: EffectsQuality =
    qualityParam === "full" || qualityParam === "off" ? qualityParam : "reduced";

  return {
    scene,
    quality,
    camera: params.get("camera") === "cinematic" ? "cinematic" : "static",
    asteroids: parseCount(params, "asteroids", scene === "playing" ? 20 : 0),
    frames: Math.max(1, parseCount(params, "frames", DEFAULT_FRAMES)),
    seed: parseCount(params, "seed", DEFAULT_SEED),
  };
}

/** Mulberry32, the same generator as `utils/rng.ts`. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function installSeededRandom(seed: number) {
  // Only the cosmetic `Math.random` stream is replaced here. Gameplay draws
  // from `utils/rng.ts`, which `applyStoreState` seeds separately.
  Math.random = createSeededRandom(seed);
}

/**
 * Re-seeds the cosmetic stream at a fixed point in the run. Called by the
 * driver right before it spawns the fixed asteroid field, so later draws are
 * independent of how component mounting interleaved earlier.
 */
export function reseedVisualRandom() {
  if (config) {
    installSeededRandom(config.seed);
  }
}

/** Lets the driver start the frame budget once the pool is mounted. */
export function beginVisualTestClock() {
  visualClock?.begin();
}

/**
 * Records that a lazily-mounted scene part has committed. Its mount-time
 * randomness is drawn before the effect runs, so the driver waits for every
 * part before posing the scene and re-seeding.
 */
export function markVisualTestMounted(part: string) {
  mountedSceneParts.add(part);
  if (part === "background") {
    mountedBackgroundRevision = sceneRevision;
  }
}

export function isVisualTestSceneMounted(): boolean {
  return (
    mountedBackgroundRevision === sceneRevision &&
    (config?.quality === "off" || mountedSceneParts.has("post-effects"))
  );
}

/**
 * Revision counter used to remount the background at the pose frame. The
 * remount re-draws its random field from the freshly seeded stream in a single
 * deterministic commit, instead of depending on when the lazy chunk first
 * resolved.
 */
export function getVisualTestSceneRevision(): number {
  return sceneRevision;
}

export function subscribeVisualTestScene(listener: () => void): () => void {
  sceneRevisionListeners.add(listener);
  return () => sceneRevisionListeners.delete(listener);
}

export function remountVisualTestScene() {
  sceneRevision += 1;
  for (const listener of sceneRevisionListeners) {
    listener();
  }
}

/**
 * Installs virtual time. One browser frame advances the clock once (all rAF
 * callbacks of a tick share a timestamp), `setTimeout` runs off the same
 * clock, and nothing advances until both `__VISUAL_START__` and
 * `beginVisualTestClock` have been called.
 */
export function installDeterministicClock(frames: number, win: Window) {
  let now = 0;
  let frame = 0;
  let lastTimestamp = -1;
  let allowed = false;
  let beginRequested = false;
  let running = false;

  const realRequestAnimationFrame = win.requestAnimationFrame.bind(win);
  const timers = new Map<number, { due: number; callback: () => void }>();
  let nextTimerId = 1;

  const runDueTimers = () => {
    // Callbacks can schedule more timers, so drain until nothing is due.
    for (;;) {
      let dueId: number | null = null;
      let dueAt = Number.POSITIVE_INFINITY;
      for (const [id, timer] of timers) {
        if (timer.due <= now && timer.due < dueAt) {
          dueAt = timer.due;
          dueId = id;
        }
      }

      if (dueId === null) {
        return;
      }

      const timer = timers.get(dueId)!;
      timers.delete(dueId);
      timer.callback();
    }
  };

  win.performance.now = () => now;
  Date.now = () => FIXED_EPOCH_MS + now;
  const realSetTimeout = win.setTimeout.bind(win);
  const realClearTimeout = win.clearTimeout.bind(win);
  win.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    // Before the clock runs, app bootstrap (Rapier init, React) still needs
    // real timers. Once running, timers move with the frame budget so HUD and
    // telemetry updates land on the same frame every run.
    if (!running) {
      return realSetTimeout(handler, timeout, ...args);
    }

    const id = nextTimerId++;
    timers.set(id, {
      due: now + Math.max(0, Number(timeout ?? 0)),
      callback: () => {
        if (typeof handler === "function") {
          (handler as (...timerArgs: unknown[]) => void)(...args);
        }
      },
    });
    return id;
  }) as typeof window.setTimeout;
  win.clearTimeout = ((id?: number) => {
    if (id === undefined) {
      return;
    }

    if (!timers.delete(id)) {
      realClearTimeout(id);
    }
  }) as typeof window.clearTimeout;

  win.__VISUAL_READY__ = false;
  win.__VISUAL_START__ = () => {
    allowed = true;
  };
  visualClock = {
    begin: () => {
      beginRequested = true;
    },
  };

  win.requestAnimationFrame = (callback: FrameRequestCallback): number =>
    realRequestAnimationFrame((timestamp) => {
      // Several consumers can schedule a frame. The browser timestamp is
      // shared by all callbacks of one tick, so time advances only once.
      if (timestamp !== lastTimestamp) {
        lastTimestamp = timestamp;
        if (allowed && beginRequested && frame < frames) {
          running = true;
          frame += 1;
          now += FRAME_MS;
          runDueTimers();
        }
      }

      callback(now);

      if (running && frame >= frames) {
        win.__VISUAL_READY__ = true;
      }
    });
}

/**
 * Pins the DOM too: HUD pulses and transitions are wall-clock animations and
 * would otherwise be caught at a different phase on each screenshot.
 */
function disableCssMotion(win: Window) {
  const style = win.document.createElement("style");
  style.dataset.visualTest = "true";
  style.textContent =
    "*, *::before, *::after { animation: none !important; transition: none !important; }";
  win.document.head.appendChild(style);
}

function applyStoreState(next: VisualTestConfig) {
  useGameStore.setState({
    reducedMotion: false,
    reducedMotionOverride: false,
    showCinematicIndicator: false,
  });

  seedRandom(next.seed);

  if (next.scene === "playing" && useGameStore.getState().gameState !== "playing") {
    useGameStore.getState().startGame();
  }

  if (useGameStore.getState().cameraMode !== next.camera) {
    useGameStore.getState().toggleCameraMode();
  }
}

/**
 * Reads the URL, installs virtual time and seeds the store.
 * Call after `bootstrapDevTelemetry` and before rendering the app.
 */
export function bootstrapVisualTestMode(): VisualTestConfig | null {
  if (!import.meta.env.DEV || typeof window === "undefined") {
    return null;
  }

  const parsed = parseVisualTestConfig(window.location.search);
  if (!parsed) {
    return null;
  }

  config = parsed;
  // Install the clock and PRNG first: `startGame` below stamps `runStartedAt`
  // and telemetry from `Date.now`/`performance.now`.
  installSeededRandom(parsed.seed);
  installDeterministicClock(parsed.frames, window);
  applyStoreState(parsed);
  disableCssMotion(window);
  // The telemetry overlay is a fixed dev panel; it would sit in every shot.
  getDevTelemetryStore()?.setOverlayVisible(false);
  markTelemetry("visual-test:bootstrap", {
    scene: parsed.scene,
    quality: parsed.quality,
    camera: parsed.camera,
    asteroids: parsed.asteroids,
    frames: parsed.frames,
  });

  return parsed;
}

export function isVisualTestMode(): boolean {
  return config !== null;
}

export function getVisualTestConfig(): VisualTestConfig | null {
  return config;
}

/** Fixed quality tier for the run, bypassing the adaptive PerformanceMonitor. */
export function getVisualTestProfile(reducedMotion: boolean): VisualProfile | null {
  return config ? createVisualProfile(config.quality, reducedMotion) : null;
}

/**
 * A deterministic asteroid field for the screenshot: golden-angle spread on a
 * shell around the platform, cycling through the three asteroid types.
 */
export function createVisualTestAsteroids(
  count: number,
): Array<{ pos: [number, number, number]; type: AsteroidType }> {
  const spawns: Array<{ pos: [number, number, number]; type: AsteroidType }> = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const y = (1 - t * 2) * 9 + 2;
    const angle = goldenAngle * i;
    const radius = 22 + (i % 4) * 4;

    spawns.push({
      pos: [Math.cos(angle) * radius, y, Math.sin(angle) * radius],
      type: ASTEROID_TYPES[i % ASTEROID_TYPES.length],
    });
  }

  return spawns;
}
