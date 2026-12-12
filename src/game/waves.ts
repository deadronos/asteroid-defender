/**
 * Progressive wave rules as plain functions.
 *
 * `AsteroidSpawner` owns the timers and the game store owns the current wave;
 * these functions decide quotas, stat scaling, composition and when a wave is
 * over, so every rule is testable without a renderer.
 */
import type { AsteroidType } from "../ecs/world";
import {
  WAVE_BASE_QUOTA,
  WAVE_CLEAR_HEALTH_BONUS,
  WAVE_MIN_SWARMER_WEIGHT,
  WAVE_QUOTA_GROWTH,
  WAVE_SPLITTER_WEIGHT_GROWTH,
  WAVE_STAT_GROWTH,
  WAVE_SWARMER_WEIGHT_DECAY,
  WAVE_TANK_WEIGHT_GROWTH,
} from "../config/waves";

export interface WaveComposition {
  swarmer: number;
  tank: number;
  splitter: number;
}

/** Waves are 1-based; anything lower is treated as the first wave. */
function waveStep(wave: number): number {
  return Math.max(1, wave) - 1;
}

/** Number of asteroids wave `wave` spawns. */
export function quotaForWave(wave: number): number {
  return WAVE_BASE_QUOTA + WAVE_QUOTA_GROWTH * waveStep(wave);
}

/** Multiplier on asteroid health, speed and damage for `wave`. */
export function statScaleForWave(wave: number): number {
  return 1 + WAVE_STAT_GROWTH * waveStep(wave);
}

/** Class mix for `wave`, normalised to sum to 1. */
export function compositionForWave(wave: number): WaveComposition {
  const step = waveStep(wave);
  const swarmer = Math.max(WAVE_MIN_SWARMER_WEIGHT, 0.5 - WAVE_SWARMER_WEIGHT_DECAY * step);
  const tank = 0.25 + WAVE_TANK_WEIGHT_GROWTH * step;
  const splitter = 0.25 + WAVE_SPLITTER_WEIGHT_GROWTH * step;
  const total = swarmer + tank + splitter;

  return { swarmer: swarmer / total, tank: tank / total, splitter: splitter / total };
}

/**
 * Weighted class pick from `roll` in `[0, 1)`. The spawner passes `random()`
 * from the seeded RNG, so a `?seed=<n>` run keeps replaying exactly.
 */
export function pickWaveAsteroidType(wave: number, roll: number): AsteroidType {
  const weights = compositionForWave(wave);
  if (roll < weights.swarmer) return "swarmer";
  if (roll < weights.swarmer + weights.tank) return "tank";
  return "splitter";
}

/**
 * A wave ends once its whole quota has spawned and the arena is empty: no
 * active asteroids and nothing left in the spawn queue (splitter fragments
 * belong to the wave that produced them).
 */
export function isWaveCleared(
  spawned: number,
  quota: number,
  activeAsteroids: number,
  queuedSpawns: number,
): boolean {
  return spawned >= quota && activeAsteroids === 0 && queuedSpawns === 0;
}

/** Breather countdown: never below zero. */
export function tickBreather(remaining: number, delta: number): number {
  return Math.max(0, remaining - delta);
}

/** Health after the wave-clear bonus, capped at `maxHealth`. */
export function applyWaveClearBonus(health: number, maxHealth: number): number {
  return Math.min(maxHealth, health + WAVE_CLEAR_HEALTH_BONUS);
}
