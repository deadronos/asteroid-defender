/**
 * Dev-only visual baseline mode, enabled with `?visual=1`.
 *
 * The Playwright harness in `tools/visual/visualBaseline.mjs` needs the same
 * pixels twice, but the scene animates on a wall clock, physics runs on frame
 * deltas, and the background draws from `Math.random()`. This module seeds the
 * background randomness here, and `VisualTestDriver` pins the render-loop clock
 * to a fixed 60 Hz step. The clock only starts when the harness calls
 * `window.__VISUAL_START__` (after lazy chunks and fonts have loaded) and holds
 * still after `frames` frames, so the screenshot always sees the same frame.
 *
 * Params: `visual=1&scene=menu|playing&quality=full|reduced|off&camera=static|
 * cinematic&asteroids=<n>&frames=<n>&seed=<n>`.
 *
 * This file is only imported by dev-only entry points; production builds never
 * activate the mode because `import.meta.env.DEV` is false.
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

let config: VisualTestConfig | null = null;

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

function installSeededRandom(seed: number) {
  // Mulberry32, matching `utils/rng.ts`. Kept local so the visual mode never
  // touches the gameplay RNG sequence the run is replaying.
  let state = seed >>> 0;
  Math.random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FRAME_MS = 1000 / 60;
const FIXED_EPOCH_MS = 1_700_000_000_000;

/**
 * Freezes time once `frames` frames have run. Until the harness calls
 * `window.__VISUAL_START__` time stands still, so lazy chunks can load without
 * consuming the frame budget.
 */
function installDeterministicClock(frames: number, win: Window) {
  let now = 0;
  let frame = 0;
  let running = false;
  const realRequestAnimationFrame = win.requestAnimationFrame.bind(win);

  win.performance.now = () => now;
  Date.now = () => FIXED_EPOCH_MS + now;
  win.__VISUAL_READY__ = false;
  win.__VISUAL_START__ = () => {
    running = true;
  };

  win.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    if (frame >= frames) {
      return 0;
    }

    if (running) {
      frame += 1;
      now += FRAME_MS;
    }

    return realRequestAnimationFrame(() => {
      callback(now);
      if (running && frame >= frames) {
        win.__VISUAL_READY__ = true;
      }
    });
  };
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
 * Reads the URL, seeds the store and installs the deterministic clock.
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
  applyStoreState(parsed);
  installSeededRandom(parsed.seed);
  installDeterministicClock(parsed.frames, window);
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
