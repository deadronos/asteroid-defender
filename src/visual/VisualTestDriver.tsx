import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { STATIC_CAMERA_LOOK, STATIC_CAMERA_POS } from "../components/cinematic/shotDefinitions";
import useGameStore from "../store/gameStore";
import { usePoolStore } from "../store/poolStore";
import { createVisualTestAsteroids, getVisualTestConfig } from "./visualTestMode";

/**
 * Frames to let every lazy-mounted cosmetic consume its randomness before the
 * asteroid field is created. Without it, activation can interleave with a
 * background mount and shift the seeded sequence between runs.
 */
const SEED_DELAY_SECONDS = 0.5;

/**
 * Dev-only scene driver for `?visual=1`.
 *
 * Poses the camera for static shots and fills the asteroid pool with a fixed
 * field, pausing the run in the same frame. The deterministic clock in
 * `visualTestMode` freezes the scene after a fixed number of frames, so the
 * harness always screenshots the same state.
 */
export default function VisualTestDriver() {
  const { camera, clock } = useThree();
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

    // Let lazy-mounted background components mount and draw their randomness
    // first, so the seeded sequence is the same on every run.
    if (clock.elapsedTime < SEED_DELAY_SECONDS) {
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
    if (config.asteroids > 0) {
      pool.activateAsteroids(createVisualTestAsteroids(config.asteroids));
      // Pause in the same frame, before the camera can see active combat, so
      // the camera timeline does not depend on effect flush timing.
      useGameStore.getState().pauseGame();
    }
  });

  return null;
}
