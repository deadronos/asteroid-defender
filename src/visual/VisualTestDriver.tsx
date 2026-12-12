import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { STATIC_CAMERA_LOOK, STATIC_CAMERA_POS } from "../components/cinematic/shotDefinitions";
import useGameStore from "../store/gameStore";
import { usePoolStore } from "../store/poolStore";
import {
  beginVisualTestClock,
  createVisualTestAsteroids,
  getVisualTestConfig,
  isVisualTestSceneMounted,
  remountVisualTestScene,
  reseedVisualRandom,
} from "./visualTestMode";

/**
 * Dev-only scene driver for `?visual=1`.
 *
 * Poses the camera for static shots and, once the asteroid pool is mounted,
 * re-seeds the cosmetic PRNG, remounts the background so its random field is
 * redrawn from that seed in one deterministic commit, fills the pool with a
 * fixed field and starts the clock. Every step runs with zero delta, so the
 * captured frame never depends on load or effect timing.
 */
export default function VisualTestDriver() {
  const { camera } = useThree();
  const config = getVisualTestConfig();
  const remountRequested = useRef(false);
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

    if (!remountRequested.current) {
      remountRequested.current = true;
      reseedVisualRandom();
      remountVisualTestScene();
      return;
    }

    // Wait for the remounted background to commit: its mount-time random draws
    // must come from the fresh seed before anything else consumes it.
    if (!isVisualTestSceneMounted()) {
      return;
    }

    seeded.current = true;
    if (config.asteroids > 0) {
      pool.activateAsteroids(createVisualTestAsteroids(config.asteroids));
      // Pause in the same frame, before the camera can see active combat, so
      // the camera timeline does not depend on effect flush timing.
      useGameStore.getState().pauseGame();
    }
    beginVisualTestClock();
  });

  return null;
}
