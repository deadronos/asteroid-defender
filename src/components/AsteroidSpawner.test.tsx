import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { act } from "react";
import AsteroidSpawner from "./AsteroidSpawner";
import { clearAsteroidSpawns, drainAsteroidSpawns } from "../ecs/asteroidSpawnQueue";
import useGameStore from "../store/gameStore";
import { WAVE_BREATHER_SECONDS } from "../config/waves";
import { quotaForWave } from "../game/waves";

// Lets act() flush updates and warn about updates outside it; vite-plus does not set it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const mounted: Renderer[] = [];
const initialState = useGameStore.getInitialState();

beforeEach(() => {
  useGameStore.setState(initialState, true);
  clearAsteroidSpawns();
});

afterEach(async () => {
  await Promise.all(mounted.splice(0).map((renderer) => renderer.unmount()));
  useGameStore.setState(initialState, true);
  clearAsteroidSpawns();
});

describe("AsteroidSpawner wave loop", () => {
  it("spawns the wave quota, clears the wave, holds a breather and starts the next wave", async () => {
    useGameStore.setState({
      gameState: "playing",
      wave: 1,
      waveSpawned: 0,
      waveQuota: 1,
      waveBreatherRemaining: 0,
    });

    const renderer = await ReactThreeTestRenderer.create(<AsteroidSpawner />);
    mounted.push(renderer);

    // Cross the initial 2s spawn interval.
    await act(async () => {
      await renderer.advanceFrames(130, 1 / 60);
    });

    expect(drainAsteroidSpawns()).toHaveLength(1);
    expect(useGameStore.getState().waveSpawned).toBe(1);

    // Quota spawned and the field is clear: the next frame ends the wave.
    await act(async () => {
      await renderer.advanceFrames(1, 1 / 60);
    });
    expect(useGameStore.getState().waveBreatherRemaining).toBe(WAVE_BREATHER_SECONDS);

    // The breather counts down in whole seconds for the HUD...
    await act(async () => {
      await renderer.advanceFrames(70, 1 / 60);
    });
    expect(useGameStore.getState().waveBreatherRemaining).toBe(3);

    // ...and the next wave starts once it expires.
    await act(async () => {
      await renderer.advanceFrames(200, 1 / 60);
    });
    const state = useGameStore.getState();
    expect(state.wave).toBe(2);
    expect(state.waveSpawned).toBe(0);
    expect(state.waveQuota).toBe(quotaForWave(2));
    expect(state.waveBreatherRemaining).toBe(0);
  }, 20000);
});
