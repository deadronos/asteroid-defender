import { create } from "zustand";
import { markTelemetry } from "../telemetry/runtime";
import { prefersReducedMotion } from "../utils/reducedMotion";
import { WAVE_BREATHER_SECONDS } from "../config/waves";
import { applyWaveClearBonus, quotaForWave } from "../game/waves";

export type GameplayState = "menu" | "playing" | "paused" | "gameover";
export type CameraMode = "cinematic" | "static";

interface GameState {
  asteroidsDestroyed: number;
  activeAsteroids: number;
  health: number;
  maxHealth: number;
  gameState: GameplayState;
  sessionId: number;
  runStartedAt: number;
  runEndedAt: number | null;
  lastDamageTime: number;
  cameraMode: CameraMode;
  /** Effective motion setting: the player's explicit choice, else the OS preference */
  reducedMotion: boolean;
  /** The player's toolbar choice. `null` means "follow the OS preference" */
  reducedMotionOverride: boolean | null;
  /** Whether the cinematic-sweep HUD label is shown during transitions */
  showCinematicIndicator: boolean;
  /** True while the cinematic camera is mid-transition between shots */
  inCinematicTransition: boolean;
  /** The target focus distance for the Depth of Field effect */
  dofFocusDistance: number;
  /** 1-based wave number of the current run. */
  wave: number;
  /** Asteroids spawned so far in the current wave. */
  waveSpawned: number;
  /** Asteroids the current wave spawns in total. */
  waveQuota: number;
  /** Whole seconds left in the between-wave breather; 0 while spawning. */
  waveBreatherRemaining: number;
  incrementDestroyed: () => void;
  setActiveAsteroids: (count: number) => void;
  takeDamage: (amount: number) => void;
  startGame: () => void;
  pauseGame: () => void;
  resumeGame: () => void;
  togglePause: () => void;
  restartGame: () => void;
  resetGame: () => void;
  recordWaveSpawn: () => void;
  completeWave: () => void;
  setWaveBreatherRemaining: (seconds: number) => void;
  beginNextWave: () => void;
  toggleCameraMode: () => void;
  toggleReducedMotion: () => void;
  setReducedMotionFromMedia: (reduce: boolean) => void;
  toggleCinematicIndicator: () => void;
  setCinematicTransition: (active: boolean) => void;
  setDofFocusDistance: (dist: number) => void;
}

const MAX_HEALTH = 100;
const DEFAULT_DOF_FOCUS_DISTANCE = 0.032;

function freshRoundState() {
  return {
    asteroidsDestroyed: 0,
    activeAsteroids: 0,
    health: MAX_HEALTH,
    runStartedAt: 0,
    runEndedAt: null,
    lastDamageTime: 0,
    dofFocusDistance: DEFAULT_DOF_FOCUS_DISTANCE,
    wave: 1,
    waveSpawned: 0,
    waveQuota: quotaForWave(1),
    waveBreatherRemaining: 0,
  };
}

function createFreshRun(sessionId: number, runStartedAt = Date.now()) {
  return {
    ...freshRoundState(),
    gameState: "playing" as const,
    sessionId: sessionId + 1,
    runStartedAt,
  };
}

function togglePausedState(gameState: GameplayState): GameplayState {
  if (gameState === "playing") {
    return "paused";
  }

  if (gameState === "paused") {
    return "playing";
  }

  return gameState;
}

const useGameStore = create<GameState>((set) => ({
  ...freshRoundState(),
  maxHealth: MAX_HEALTH,
  gameState: "menu",
  sessionId: 0,
  lastDamageTime: 0,
  cameraMode: "cinematic",
  reducedMotion: prefersReducedMotion(),
  reducedMotionOverride: null,
  showCinematicIndicator: true,
  inCinematicTransition: false,
  dofFocusDistance: DEFAULT_DOF_FOCUS_DISTANCE,

  incrementDestroyed: () =>
    set((state) => ({
      asteroidsDestroyed: state.asteroidsDestroyed + 1,
    })),

  setActiveAsteroids: (count) => set({ activeAsteroids: count }),

  takeDamage: (amount) =>
    set((state) => {
      if (state.gameState !== "playing") return state;
      const now = Date.now();
      const newHealth = Math.max(0, state.health - amount);
      markTelemetry("game:damage", {
        amount,
        health: newHealth,
      });
      if (newHealth === 0) {
        markTelemetry("game:over", {
          sessionId: state.sessionId,
        });
      }
      return {
        health: newHealth,
        gameState: newHealth === 0 ? "gameover" : state.gameState,
        runEndedAt: newHealth === 0 ? (state.runEndedAt ?? now) : state.runEndedAt,
        lastDamageTime: now,
      };
    }),

  startGame: () =>
    set((state) => {
      const nextState = createFreshRun(state.sessionId);
      markTelemetry("game:start", {
        sessionId: nextState.sessionId,
      });
      return nextState;
    }),

  pauseGame: () =>
    set((state) => {
      if (state.gameState !== "playing") return state;
      markTelemetry("game:pause", {
        sessionId: state.sessionId,
      });
      return { gameState: "paused" };
    }),

  resumeGame: () =>
    set((state) => {
      if (state.gameState !== "paused") return state;
      markTelemetry("game:resume", {
        sessionId: state.sessionId,
      });
      return { gameState: "playing" };
    }),

  togglePause: () =>
    set((state) => {
      const nextGameState = togglePausedState(state.gameState);
      if (nextGameState === state.gameState) {
        return state;
      }

      markTelemetry("game:toggle-pause", {
        sessionId: state.sessionId,
        nextState: nextGameState,
      });
      return { gameState: nextGameState };
    }),

  restartGame: () =>
    set((state) => {
      const nextState = createFreshRun(state.sessionId);
      markTelemetry("game:restart", {
        sessionId: nextState.sessionId,
      });
      return nextState;
    }),

  resetGame: () =>
    set((state) => {
      const nextState = createFreshRun(state.sessionId);
      markTelemetry("game:reset", {
        sessionId: nextState.sessionId,
      });
      return nextState;
    }),

  recordWaveSpawn: () =>
    set((state) =>
      state.waveSpawned >= state.waveQuota ? state : { waveSpawned: state.waveSpawned + 1 },
    ),

  completeWave: () =>
    set((state) => {
      // The spawner only calls this once the arena is clear, but guard against
      // a double call so the bonus and breather cannot apply twice.
      if (state.waveBreatherRemaining > 0 || state.waveSpawned < state.waveQuota) return state;

      markTelemetry("wave:complete", { wave: state.wave });
      return {
        waveBreatherRemaining: WAVE_BREATHER_SECONDS,
        health: applyWaveClearBonus(state.health, state.maxHealth),
      };
    }),

  setWaveBreatherRemaining: (seconds) =>
    set({ waveBreatherRemaining: Math.max(0, Math.ceil(seconds)) }),

  beginNextWave: () =>
    set((state) => {
      const wave = state.wave + 1;
      markTelemetry("wave:start", { wave });
      return {
        wave,
        waveSpawned: 0,
        waveQuota: quotaForWave(wave),
        waveBreatherRemaining: 0,
      };
    }),

  toggleCameraMode: () =>
    set((state) => ({
      ...(markTelemetry("camera:toggle-mode", {
        nextMode: state.cameraMode === "cinematic" ? "static" : "cinematic",
      }),
      {}),
      cameraMode: state.cameraMode === "cinematic" ? "static" : "cinematic",
    })),

  toggleReducedMotion: () =>
    set((state) => ({
      ...(markTelemetry("camera:toggle-reduced-motion", {
        reducedMotion: !state.reducedMotion,
      }),
      {}),
      reducedMotion: !state.reducedMotion,
      reducedMotionOverride: !state.reducedMotion,
    })),

  // An explicit choice always wins, so OS changes only apply while it is unset.
  setReducedMotionFromMedia: (reduce) =>
    set((state) => (state.reducedMotionOverride === null ? { reducedMotion: reduce } : state)),

  toggleCinematicIndicator: () =>
    set((state) => ({
      showCinematicIndicator: !state.showCinematicIndicator,
    })),

  setCinematicTransition: (active) => set({ inCinematicTransition: active }),

  setDofFocusDistance: (dist) => set({ dofFocusDistance: dist }),
}));

export default useGameStore;
