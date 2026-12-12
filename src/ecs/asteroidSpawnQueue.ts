import { AsteroidType } from "./world";
import { markTelemetry } from "../telemetry/runtime";
import { nextId } from "../utils/id";
import { MAX_PENDING_SPAWNS } from "../config/spawning";
import { ASTEROID_CONFIGS } from "../components/asteroid/config";
import { recordSpawnEnqueued, recordSpawnOverflow, setSpawnQueueDepth } from "./spawnStats";

export interface SpawnData {
  id: string;
  pos: [number, number, number];
  type: AsteroidType;
  /**
   * Where this spawn came from. Fragment spawns produced by splitter
   * destruction are tagged so the reserved pool headroom and telemetry can
   * distinguish them from the ambient spawner. Defaults to "ambient".
   */
  source?: "ambient" | "fragment";
  /**
   * Multiplier on `type`'s base health, applied when the ECS entity is
   * created. Fragment spawns inherit their parent's `fragments.healthScale`;
   * undefined means full health.
   */
  healthScale?: number;
  /**
   * Wave stat multiplier on health, speed and damage, carried from the
   * spawner so an asteroid keeps the stats of the wave that spawned it even
   * if the queue drains after the wave advances. Undefined means wave 1.
   */
  statScale?: number;
}

let pendingSpawns: SpawnData[] = [];
// Reused across drains so the per-frame drain does not allocate a new array.
const drainBuffer: SpawnData[] = [];

/** Returns whether the spawn was queued; `false` means the safety valve dropped it. */
export function enqueueAsteroidSpawn(spawn: SpawnData): boolean {
  // Safety valve: never let the queue grow without bound. Fragment bursts are
  // bounded by the asteroid pool, so realistic bursts stay under this.
  if (pendingSpawns.length >= MAX_PENDING_SPAWNS) {
    recordSpawnOverflow(1);
    markTelemetry("spawn-queue:overflow", {
      dropped: 1,
      queued: pendingSpawns.length,
      type: spawn.type,
      source: spawn.source ?? "ambient",
    });
    return false;
  }

  pendingSpawns.push(spawn);
  recordSpawnEnqueued(spawn.source ?? "ambient");
  setSpawnQueueDepth(pendingSpawns.length);
  markTelemetry("spawn-queue:enqueue", {
    queued: pendingSpawns.length,
    type: spawn.type,
    source: spawn.source ?? "ambient",
  });
  return true;
}

/** Spawns waiting in the queue, including splitter fragments. */
export function pendingSpawnCount(): number {
  return pendingSpawns.length;
}

/**
 * Enqueue the fragments configured for `type` (see
 * `ASTEROID_CONFIGS[type].fragments`) when it is destroyed.
 *
 * Routes fragments through the same queue as regular spawns so that:
 *  - The proximity backpressure in AsteroidSpawner observes fragment
 *    activations.
 *  - Pool-starvation telemetry is reported via the same path.
 *  - The dev telemetry overlay shows the true activation rate.
 *
 * Offsets are derived from `fragments.spread`: the outermost fragment sits
 * `spread` units from the parent on X and the rest are spaced evenly between
 * `-spread` and `+spread`, so fragments never spawn co-located (overlapping
 * colliders make the first Rapier frame unpredictable). `healthScale` rides
 * along on the spawn so the pool can give each fragment its configured health,
 * and `statScale` keeps the parent wave's stat multiplier.
 */
export function enqueueAsteroidFragment(
  pos: [number, number, number],
  type: AsteroidType,
  statScale = 1,
) {
  const fragments = ASTEROID_CONFIGS[type].fragments;
  if (!fragments) return;

  const step = fragments.count > 1 ? (fragments.spread * 2) / (fragments.count - 1) : 0;
  for (let i = 0; i < fragments.count; i++) {
    const dx = fragments.count > 1 ? fragments.spread - i * step : 0;
    enqueueAsteroidSpawn({
      id: nextId(),
      pos: [pos[0] + dx, pos[1], pos[2]],
      type: fragments.type,
      source: "fragment",
      healthScale: fragments.healthScale,
      statScale,
    });
  }
}

/**
 * Removes and returns up to `maxCount` queued spawns in FIFO order. Callers
 * pass a per-frame budget to spread bursts across frames; the remainder stays
 * queued for the next call. Omit `maxCount` to drain everything.
 */
export function drainAsteroidSpawns(maxCount = Number.POSITIVE_INFINITY): SpawnData[] {
  const drainCount = Math.min(maxCount, pendingSpawns.length);
  if (drainCount <= 0) return [];

  const drained = drainBuffer;
  drained.length = 0;
  for (let i = 0; i < drainCount; i++) {
    drained.push(pendingSpawns[i]);
  }

  // Remove the consumed prefix in place (no allocation).
  pendingSpawns.copyWithin(0, drainCount);
  pendingSpawns.length -= drainCount;

  setSpawnQueueDepth(pendingSpawns.length);
  markTelemetry("spawn-queue:drain", {
    count: drained.length,
    remaining: pendingSpawns.length,
  });

  return drained;
}

export function clearAsteroidSpawns() {
  if (pendingSpawns.length > 0) {
    markTelemetry("spawn-queue:clear", {
      count: pendingSpawns.length,
    });
  }
  pendingSpawns.length = 0;
  drainBuffer.length = 0;
  setSpawnQueueDepth(0);
}
