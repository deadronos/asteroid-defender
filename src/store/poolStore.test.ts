import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { getSpawnStatsSnapshot, resetSpawnStats } from "../ecs/spawnStats";
import { EXPLOSION_POOL_SIZE } from "../config/spawning";
import { usePoolStore } from "./poolStore";

const initialState = usePoolStore.getInitialState();

beforeEach(() => {
  usePoolStore.setState(initialState, true);
  usePoolStore.getState().resetPools(60);
  resetSpawnStats();
});

describe("poolStore: activateAsteroids", () => {
  it("activates the requested slots", () => {
    const store = usePoolStore.getState();

    store.activateAsteroids([
      { pos: [1, 0, 0], type: "swarmer" },
      { pos: [2, 0, 0], type: "tank" },
    ]);

    const after = usePoolStore.getState();
    const active = after.asteroids.filter((a) => a.active);
    expect(active).toHaveLength(2);
    // Slot assignment is free-list driven, so the order positions are
    // read out is non-deterministic. Compare the sorted sets.
    const activePositions = active.map((a) => a.pos).sort((a, b) => a[0] - b[0]);
    expect(activePositions).toEqual([
      [1, 0, 0],
      [2, 0, 0],
    ]);
    expect(active.map((a) => a.type).sort()).toEqual(["swarmer", "tank"]);
    expect(after.activeAsteroidCount).toBe(2);
  });

  it("no-op on empty input", () => {
    const store = usePoolStore.getState();
    const before = usePoolStore.getState().asteroids;

    store.activateAsteroids([]);

    const after = usePoolStore.getState();
    expect(after.asteroids).toBe(before);
    expect(after.activeAsteroidCount).toBe(0);
  });

  it("carries the health scale onto the slot and does not leak it into a reused slot", () => {
    const store = usePoolStore.getState();

    store.activateAsteroids([{ pos: [1, 0, 0], type: "swarmer", healthScale: 0.5 }]);
    const active = usePoolStore.getState().asteroids.find((a) => a.active)!;
    expect(active.healthScale).toBe(0.5);

    usePoolStore.getState().deactivateAsteroid(active.id);
    // The free list is LIFO, so this reuses the slot that carried the scale.
    store.activateAsteroids([{ pos: [2, 0, 0], type: "swarmer" }]);

    const reused = usePoolStore.getState().asteroids.find((a) => a.id === active.id)!;
    expect(reused.active).toBe(true);
    expect(reused.healthScale).toBeUndefined();
  });

  it("carries the wave stat scale onto the slot (fast path) and clears it on deactivate", () => {
    const store = usePoolStore.getState();

    store.activateAsteroids([{ pos: [1, 0, 0], type: "tank", statScale: 1.5 }]);
    const active = usePoolStore.getState().asteroids.find((a) => a.active)!;
    expect(active.statScale).toBe(1.5);

    usePoolStore.getState().deactivateAsteroid(active.id);
    const freed = usePoolStore.getState().asteroids.find((a) => a.id === active.id)!;
    expect(freed.active).toBe(false);
    expect(freed.statScale).toBeUndefined();
  });

  it("carries the wave stat scale onto the slot (slow path)", () => {
    // Force the free-list rebuild path.
    usePoolStore.setState({ asteroidFreeList: [] });

    usePoolStore
      .getState()
      .activateAsteroids([{ pos: [2, 0, 0], type: "splitter", statScale: 1.5 }]);

    const active = usePoolStore.getState().asteroids.find((a) => a.active)!;
    expect(active.statScale).toBe(1.5);
  });

  it("does not leak the wave stat scale into a reused slot", () => {
    const store = usePoolStore.getState();

    store.activateAsteroids([{ pos: [1, 0, 0], type: "tank", statScale: 1.5 }]);
    const active = usePoolStore.getState().asteroids.find((a) => a.active)!;
    usePoolStore.getState().deactivateAsteroid(active.id);

    // The free list is LIFO, so this reuses the slot that carried the scale.
    store.activateAsteroids([{ pos: [2, 0, 0], type: "tank" }]);

    const reused = usePoolStore.getState().asteroids.find((a) => a.id === active.id)!;
    expect(reused.active).toBe(true);
    expect(reused.statScale).toBeUndefined();
  });

  it("drops the wave stat scale on resetPools", () => {
    usePoolStore.getState().activateAsteroids([{ pos: [1, 0, 0], type: "tank", statScale: 1.5 }]);
    expect(usePoolStore.getState().asteroids.some((a) => a.statScale === 1.5)).toBe(true);

    usePoolStore.getState().resetPools(60);

    expect(usePoolStore.getState().asteroids.every((a) => a.statScale === undefined)).toBe(true);
  });

  it("warns and drops excess spawns when the pool is full", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const store = usePoolStore.getState();

    // Fill the pool
    store.activateAsteroids(
      Array.from({ length: 60 }, (_, i) => ({
        pos: [i, 0, 0] as [number, number, number],
        type: "swarmer" as const,
      })),
    );
    expect(usePoolStore.getState().activeAsteroidCount).toBe(60);

    // Try to activate one more
    store.activateAsteroids([{ pos: [99, 0, 0], type: "swarmer" }]);

    // Should be a no-op: count unchanged, no slot activated
    expect(usePoolStore.getState().activeAsteroidCount).toBe(60);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("poolStore: saturation handling", () => {
  const fill = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      pos: [i, 0, 0] as [number, number, number],
      type: "swarmer" as const,
    }));

  it("records successful activations", () => {
    usePoolStore.getState().activateAsteroids([
      { pos: [1, 0, 0], type: "swarmer" },
      { pos: [2, 0, 0], type: "tank" },
    ]);

    const snapshot = getSpawnStatsSnapshot();
    expect(snapshot.activations).toBe(2);
    expect(snapshot.starvedDrops).toBe(0);
  });

  it("warns only once per saturation episode and counts starved drops", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const store = usePoolStore.getState();
      store.activateAsteroids(fill(60));
      expect(warn).toHaveBeenCalledTimes(0);

      // First drop in the episode warns.
      store.activateAsteroids([{ pos: [99, 0, 0], type: "swarmer" }]);
      expect(warn).toHaveBeenCalledTimes(1);

      // Subsequent drops in the same episode stay quiet.
      store.activateAsteroids([{ pos: [98, 0, 0], type: "swarmer" }]);
      expect(warn).toHaveBeenCalledTimes(1);

      // Freeing a slot ends the episode; the next activation succeeds quietly.
      const activeId = usePoolStore.getState().asteroids.find((a) => a.active)!.id;
      usePoolStore.getState().deactivateAsteroid(activeId);
      store.activateAsteroids([{ pos: [97, 0, 0], type: "swarmer" }]);
      expect(warn).toHaveBeenCalledTimes(1);

      // Saturating again starts a new episode and warns once more.
      store.activateAsteroids([{ pos: [96, 0, 0], type: "swarmer" }]);
      expect(warn).toHaveBeenCalledTimes(2);

      expect(getSpawnStatsSnapshot().starvedDrops).toBeGreaterThanOrEqual(2);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("poolStore: deactivateAsteroid", () => {
  it("deactivates by id and frees the slot", () => {
    const store = usePoolStore.getState();
    store.activateAsteroids([{ pos: [1, 0, 0], type: "swarmer" }]);
    const id = usePoolStore.getState().asteroids.find((a) => a.active)!.id;

    store.deactivateAsteroid(id);

    const after = usePoolStore.getState();
    expect(after.asteroids.find((a) => a.id === id)!.active).toBe(false);
    expect(after.activeAsteroidCount).toBe(0);
    expect(after.asteroidFreeList).toContain(after.asteroids.findIndex((a) => a.id === id));
  });

  it("ignores unknown ids", () => {
    const store = usePoolStore.getState();
    store.activateAsteroids([{ pos: [1, 0, 0], type: "swarmer" }]);

    store.deactivateAsteroid("does-not-exist");

    expect(usePoolStore.getState().activeAsteroidCount).toBe(1);
  });
});

describe("poolStore: activeAsteroidCount maintenance", () => {
  it("is zero after resetPools", () => {
    expect(usePoolStore.getState().activeAsteroidCount).toBe(0);
  });

  it("increments on activate and decrements on deactivate", () => {
    const store = usePoolStore.getState();
    store.activateAsteroids([{ pos: [1, 0, 0], type: "swarmer" }]);
    expect(usePoolStore.getState().activeAsteroidCount).toBe(1);

    const id = usePoolStore.getState().asteroids.find((a) => a.active)!.id;
    store.deactivateAsteroid(id);
    expect(usePoolStore.getState().activeAsteroidCount).toBe(0);
  });

  it("tracks count correctly across many activations and deactivations", () => {
    const store = usePoolStore.getState();
    const ids: string[] = [];

    for (let i = 0; i < 10; i++) {
      store.activateAsteroids([{ pos: [i, 0, 0], type: "swarmer" }]);
      const active = usePoolStore.getState().asteroids.find((a) => a.active && a.pos[0] === i);
      if (active) ids.push(active.id);
    }
    expect(usePoolStore.getState().activeAsteroidCount).toBe(10);

    for (const id of ids) {
      usePoolStore.getState().deactivateAsteroid(id);
    }
    expect(usePoolStore.getState().activeAsteroidCount).toBe(0);
  });
});

describe("poolStore: resetPools", () => {
  it("zeros active count and re-initializes free lists", () => {
    const store = usePoolStore.getState();
    store.activateAsteroids([{ pos: [1, 0, 0], type: "swarmer" }]);
    expect(usePoolStore.getState().activeAsteroidCount).toBe(1);

    store.resetPools(60);

    const after = usePoolStore.getState();
    expect(after.activeAsteroidCount).toBe(0);
    expect(after.asteroids).toHaveLength(60);
    expect(after.asteroidFreeList).toHaveLength(60);
    expect(after.asteroidIdToIndex.size).toBe(0);
  });

  it("sizes the explosion pool independently of the asteroid pool", () => {
    usePoolStore.getState().resetPools(60);

    const after = usePoolStore.getState();
    expect(after.explosions).toHaveLength(EXPLOSION_POOL_SIZE);
    expect(after.explosionFreeList).toHaveLength(EXPLOSION_POOL_SIZE);
  });

  it("drops explosion triggers once every explosion slot is active", () => {
    const store = usePoolStore.getState();
    for (let i = 0; i < EXPLOSION_POOL_SIZE; i++) {
      store.triggerExplosion([i, 0, 0], "swarmer");
    }
    expect(usePoolStore.getState().explosions.filter((e) => e.active)).toHaveLength(
      EXPLOSION_POOL_SIZE,
    );

    store.triggerExplosion([99, 0, 0], "tank");

    const after = usePoolStore.getState();
    expect(after.explosions.filter((e) => e.active)).toHaveLength(EXPLOSION_POOL_SIZE);
    expect(after.explosions.some((e) => e.pos[0] === 99)).toBe(false);
  });
});

/**
 * Regression tests for #156: pool slots used to be mutated in place, so
 * `useShallow` subscribers (`AsteroidLayer`, `ExplosionLayer`) saw an array
 * whose elements were all still referentially equal and skipped the update.
 * Every slot transition must now replace the slot object.
 */
describe("poolStore: copy-on-write slot identity", () => {
  const activeAsteroidIndex = () => usePoolStore.getState().asteroids.findIndex((a) => a.active);
  const activeExplosionIndex = () => usePoolStore.getState().explosions.findIndex((e) => e.active);

  it("replaces the asteroid slot object when activating (fast path)", () => {
    const before = usePoolStore.getState().asteroids;
    const beforeSlot = before[before.length - 1];

    usePoolStore.getState().activateAsteroids([{ pos: [1, 0, 0], type: "tank" }]);

    const idx = activeAsteroidIndex();
    const after = usePoolStore.getState().asteroids;
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(after[idx]).not.toBe(beforeSlot);
    expect(after[idx].id).toBe(beforeSlot.id);
    expect(after[idx].active).toBe(true);
    expect(after[idx].pos).toEqual([1, 0, 0]);
    expect(after[idx].type).toBe("tank");
  });

  it("replaces the asteroid slot object when activating (slow path)", () => {
    // Force the free-list rebuild path.
    usePoolStore.setState({ asteroidFreeList: [] });
    const beforeSlot = usePoolStore.getState().asteroids[59];

    usePoolStore.getState().activateAsteroids([{ pos: [2, 0, 0], type: "splitter" }]);

    const idx = activeAsteroidIndex();
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(usePoolStore.getState().asteroids[idx]).not.toBe(beforeSlot);
    expect(usePoolStore.getState().asteroids[idx].active).toBe(true);
  });

  it("replaces the asteroid slot object when deactivating", () => {
    usePoolStore.getState().activateAsteroids([{ pos: [1, 0, 0], type: "swarmer" }]);
    const idx = activeAsteroidIndex();
    const beforeSlot = usePoolStore.getState().asteroids[idx];

    usePoolStore.getState().deactivateAsteroid(beforeSlot.id);

    const afterSlot = usePoolStore.getState().asteroids[idx];
    expect(afterSlot).not.toBe(beforeSlot);
    expect(afterSlot.id).toBe(beforeSlot.id);
    expect(afterSlot.active).toBe(false);
  });

  it("replaces an asteroid slot object when a slot is reused after death", () => {
    usePoolStore.getState().activateAsteroids([{ pos: [1, 0, 0], type: "swarmer" }]);
    const idx = activeAsteroidIndex();
    const firstSlot = usePoolStore.getState().asteroids[idx];

    usePoolStore.getState().deactivateAsteroid(firstSlot.id);
    usePoolStore.getState().activateAsteroids([{ pos: [5, 0, 0], type: "swarmer" }]);

    const after = usePoolStore.getState().asteroids;
    // LIFO free list hands the same slot back out.
    expect(after[idx]).not.toBe(firstSlot);
    expect(after[idx].pos).toEqual([5, 0, 0]);
    expect(after[idx].active).toBe(true);
  });

  it("replaces the explosion slot object when triggering (fast path)", () => {
    const explosions = usePoolStore.getState().explosions;
    const beforeSlot = explosions[explosions.length - 1];

    usePoolStore.getState().triggerExplosion([1, 2, 3], "tank");

    const idx = activeExplosionIndex();
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(usePoolStore.getState().explosions[idx]).not.toBe(beforeSlot);
    expect(usePoolStore.getState().explosions[idx].active).toBe(true);
    expect(usePoolStore.getState().explosions[idx].pos).toEqual([1, 2, 3]);
  });

  it("replaces the explosion slot object when triggering (slow path)", () => {
    usePoolStore.setState({ explosionFreeList: [] });
    const explosions = usePoolStore.getState().explosions;
    const beforeSlot = explosions[explosions.length - 1];

    usePoolStore.getState().triggerExplosion([4, 5, 6], "splitter");

    const idx = activeExplosionIndex();
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(usePoolStore.getState().explosions[idx]).not.toBe(beforeSlot);
    expect(usePoolStore.getState().explosions[idx].active).toBe(true);
  });

  it("replaces the explosion slot object when deactivating", () => {
    usePoolStore.getState().triggerExplosion([1, 2, 3], "swarmer");
    const idx = activeExplosionIndex();
    const beforeSlot = usePoolStore.getState().explosions[idx];

    usePoolStore.getState().deactivateExplosion(beforeSlot.id);

    const afterSlot = usePoolStore.getState().explosions[idx];
    expect(afterSlot).not.toBe(beforeSlot);
    expect(afterSlot.id).toBe(beforeSlot.id);
    expect(afterSlot.active).toBe(false);
  });

  it("keeps untouched slots referentially stable", () => {
    usePoolStore.getState().activateAsteroids([{ pos: [1, 0, 0], type: "swarmer" }]);
    const before = usePoolStore.getState().asteroids;
    const idx = activeAsteroidIndex();

    usePoolStore.getState().activateAsteroids([{ pos: [2, 0, 0], type: "swarmer" }]);

    const after = usePoolStore.getState().asteroids;
    expect(after[idx]).toBe(before[idx]);
  });
});
