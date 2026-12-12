import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { STATIC_CAMERA_LOOK, STATIC_CAMERA_POS } from "../components/cinematic/shotDefinitions";
import useGameStore from "../store/gameStore";
import { usePoolStore } from "../store/poolStore";
import {
  beginVisualTestClock,
  createVisualTestAsteroids,
  getVisualTestConfig,
  reseedVisualRandom,
} from "./visualTestMode";

/**
 * Dev-only scene driver for `?visual=1`.
 *
 * Poses the camera for static shots and, once the asteroid pool is mounted,
 * re-seeds the cosmetic PRNG, fills the pool with a fixed field, pauses the run
 * and starts the deterministic clock. Every step happens on one frame, so the
 * captured frame never depends on effect-flush timing.
 */
export default function VisualTestDriver() {
  const { camera } = useThree();
  const config = getVisualTestConfig();
  const seeded = useRef(false);

  useLayoutEffect(() => {
    if (config?.camera !== "static") {
      return;
    }

    camera.position.copy(STATIC_CAMERA_POS);
    camera.lookAt(STATIC_CAMERA_LOOK);
  }, [camera, config]);

  useFrame(() => {
    if (!config || seeded.current) {
      return;
    }

    // `useAsteroidManager` allocates the pool in a passive effect, which can
    // flush a frame after the first rAF; wait for it or the activation is
    // wiped by the reset.
    const pool = usePoolStore.getState();
    if (pool.asteroids.length === 0) {
      return;
    }

    seeded.current = true;
    // Fix the cosmetic stream at a known point before anything else draws
    // from it, then pose the field and stop the simulation in the same frame.
    reseedVisualRandom();
    if (config.asteroids > 0) {
      pool.activateAsteroids(createVisualTestAsteroids(config.asteroids));
      useGameStore.getState().pauseGame();
    }
    beginVisualTestClock();
  });

  return null;
}
