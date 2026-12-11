import type { AsteroidType } from "../../ecs/world";

/**
 * Composition of the fragments a splitting asteroid leaves behind.
 *
 * Lives next to the parent's own stats so tuning a splitter (health, radius,
 * children) happens in one place instead of two unrelated modules (#181).
 */
export interface AsteroidFragmentsConfig {
  /** Asteroid type spawned for each fragment. */
  type: AsteroidType;
  /** Number of fragments spawned. */
  count: number;
  /**
   * Offset of the outermost fragment from the parent on X. `count` fragments
   * are spaced evenly between `-spread` and `+spread`, so they never spawn
   * co-located (overlapping colliders make the first Rapier frame
   * unpredictable).
   */
  spread: number;
  /**
   * Multiplier on the fragment type's base health. `1` preserves the
   * historical full-strength fragments; #181 proposed `0.5`, but halving
   * fragment health is a balance change for the maintainer to decide.
   */
  healthScale: number;
}

export interface AsteroidConfig {
  radius: number;
  speed: number;
  health: number;
  color: string;
  damage: number;
  /** Children spawned on destruction (free of charge to the ambient cap). */
  fragments?: AsteroidFragmentsConfig;
}

export const ASTEROID_CONFIGS: Record<AsteroidType, AsteroidConfig> = {
  swarmer: { radius: 0.8, speed: 13, health: 40, color: "#d4a843", damage: 5 },
  tank: { radius: 3.0, speed: 3, health: 350, color: "#555555", damage: 30 },
  splitter: {
    radius: 1.5,
    speed: 7,
    health: 100,
    color: "#a855f7",
    damage: 10,
    fragments: { type: "swarmer", count: 2, spread: 2, healthScale: 1 },
  },
};
