import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { countAsteroidsInRange } from "../ecs/world";
import { enqueueAsteroidSpawn, pendingSpawnCount } from "../ecs/asteroidSpawnQueue";
import useGameStore from "../store/gameStore";
import { usePoolStore } from "../store/poolStore";
import { nextId } from "../utils/id";
import { getRandomSpherePosition } from "../utils/math";
import { INITIAL_SPAWN_INTERVAL } from "../config/spawning";
import { WAVE_BREATHER_SECONDS } from "../config/waves";
import { PROXIMITY_PROBE_RADIUS, SPAWN_RADIUS } from "../config/arena";
import { isWaveCleared, statScaleForWave, tickBreather } from "../game/waves";
import { nextSpawnInterval, pickAsteroidType, shouldEnqueueAmbient } from "./spawner/helpers";

export default function AsteroidSpawner() {
  const originRef = useRef(new THREE.Vector3(0, 0, 0));
  const spawnTimer = useRef(0);
  const currentInterval = useRef(INITIAL_SPAWN_INTERVAL);
  // Precise breather countdown. The store keeps whole seconds for the HUD, so
  // the fraction lives here instead of waking subscribers every frame.
  const breatherRemaining = useRef(0);
  const sessionId = useGameStore((state) => state.sessionId);

  useEffect(() => {
    spawnTimer.current = 0;
    currentInterval.current = INITIAL_SPAWN_INTERVAL;
    breatherRemaining.current = 0;
  }, [sessionId]);

  useFrame((_, delta) => {
    const store = useGameStore.getState();
    if (store.gameState !== "playing") return;

    // Between waves: count down, then start the next wave.
    if (breatherRemaining.current > 0) {
      breatherRemaining.current = tickBreather(breatherRemaining.current, delta);
      const secondsLeft = Math.ceil(breatherRemaining.current);
      if (secondsLeft !== store.waveBreatherRemaining) {
        store.setWaveBreatherRemaining(secondsLeft);
      }
      if (breatherRemaining.current === 0) {
        store.beginNextWave();
        spawnTimer.current = 0;
        currentInterval.current = INITIAL_SPAWN_INTERVAL;
      }
      return;
    }

    const activeCount = usePoolStore.getState().activeAsteroidCount;
    const queuedSpawns = pendingSpawnCount();

    // The wave is over once its quota has spawned and the arena is clear.
    if (isWaveCleared(store.waveSpawned, store.waveQuota, activeCount, queuedSpawns)) {
      breatherRemaining.current = WAVE_BREATHER_SECONDS;
      store.completeWave();
      return;
    }

    spawnTimer.current += delta;

    if (spawnTimer.current >= currentInterval.current) {
      spawnTimer.current = 0;

      const closeCount = countAsteroidsInRange(originRef.current, PROXIMITY_PROBE_RADIUS);
      currentInterval.current = nextSpawnInterval(currentInterval.current, closeCount);

      // Reserve pool headroom for splitter fragments: stop ambient spawning
      // once the ambient cap is reached. The interval still adapts above so
      // backpressure resumes immediately when the field clears.
      if (!shouldEnqueueAmbient(activeCount)) {
        return;
      }

      // This wave has spawned its quota; wait for the arena to clear.
      if (store.waveSpawned >= store.waveQuota) {
        return;
      }

      const enqueued = enqueueAsteroidSpawn({
        id: nextId(),
        pos: getRandomSpherePosition(SPAWN_RADIUS),
        type: pickAsteroidType(store.wave),
        statScale: statScaleForWave(store.wave),
      });
      if (enqueued) {
        store.recordWaveSpawn();
      }
    }
  });

  return null;
}
