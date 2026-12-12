/**
 * Tuning for the progressive wave system.
 *
 * Waves sit on top of the ambient spawner: each wave spawns `quota` asteroids
 * at the existing pressure-adaptive interval, then the arena must be cleared
 * before a breather starts. `AMBIENT_ACTIVE_CAP` in `config/spawning.ts`
 * remains the hard cap on simultaneous ambient asteroids.
 */

/** Asteroids the first wave spawns. */
export const WAVE_BASE_QUOTA = 8;

/** Extra asteroids per wave after the first. */
export const WAVE_QUOTA_GROWTH = 4;

/** Pause between clearing a wave and starting the next one, in seconds. */
export const WAVE_BREATHER_SECONDS = 4;

/** Added to the health, speed and damage multiplier per wave (linear). */
export const WAVE_STAT_GROWTH = 0.05;

/** Health restored when a wave is cleared. */
export const WAVE_CLEAR_HEALTH_BONUS = 10;

/**
 * Composition drift per wave: swarmers lose share while tanks and splitters
 * gain it, so later waves are heavier than the opening one.
 */
export const WAVE_SWARMER_WEIGHT_DECAY = 0.03;
export const WAVE_TANK_WEIGHT_GROWTH = 0.02;
export const WAVE_SPLITTER_WEIGHT_GROWTH = 0.01;

/** Swarmers never drop below this share, so every wave stays mixed. */
export const WAVE_MIN_SWARMER_WEIGHT = 0.2;
