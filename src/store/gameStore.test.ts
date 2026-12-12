import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import useGameStore from "./gameStore";
import { WAVE_BREATHER_SECONDS, WAVE_CLEAR_HEALTH_BONUS } from "../config/waves";
import { quotaForWave } from "../game/waves";

const initialState = useGameStore.getInitialState();

beforeEach(() => {
  useGameStore.setState(initialState, true);
});

describe("gameStore gameplay state machine", () => {
  it("starts in menu state", () => {
    const state = useGameStore.getState();

    expect(state.gameState).toBe("menu");
    expect(state.health).toBe(state.maxHealth);
    expect(state.sessionId).toBe(0);
    expect(state.runStartedAt).toBe(0);
    expect(state.runEndedAt).toBeNull();
  });

  it("startGame resets counters and begins a new session", () => {
    useGameStore.setState({
      asteroidsDestroyed: 12,
      activeAsteroids: 8,
      health: 14,
      lastDamageTime: Date.now(),
    });

    const before = useGameStore.getState().sessionId;
    useGameStore.getState().startGame();
    const after = useGameStore.getState();

    expect(after.gameState).toBe("playing");
    expect(after.asteroidsDestroyed).toBe(0);
    expect(after.activeAsteroids).toBe(0);
    expect(after.health).toBe(after.maxHealth);
    expect(after.lastDamageTime).toBe(0);
    expect(after.sessionId).toBe(before + 1);
  });

  it("supports pause and resume transitions", () => {
    useGameStore.getState().startGame();
    useGameStore.getState().pauseGame();
    expect(useGameStore.getState().gameState).toBe("paused");

    useGameStore.getState().resumeGame();
    expect(useGameStore.getState().gameState).toBe("playing");
  });

  it("only applies damage while playing", () => {
    useGameStore.getState().startGame();
    useGameStore.getState().pauseGame();

    const before = useGameStore.getState().health;
    useGameStore.getState().takeDamage(20);
    expect(useGameStore.getState().health).toBe(before);

    useGameStore.getState().resumeGame();
    useGameStore.getState().takeDamage(20);
    expect(useGameStore.getState().health).toBe(before - 20);
  });

  it("clamps health to a minimum of 0 when damage exceeds current health", () => {
    useGameStore.getState().startGame();
    useGameStore.getState().takeDamage(useGameStore.getState().maxHealth + 50);
    expect(useGameStore.getState().health).toBe(0);
  });

  it("sets gameover when health reaches zero and restart creates fresh run", () => {
    useGameStore.getState().startGame();
    useGameStore.getState().takeDamage(1000);
    expect(useGameStore.getState().gameState).toBe("gameover");

    const before = useGameStore.getState().sessionId;
    useGameStore.getState().restartGame();

    const after = useGameStore.getState();
    expect(after.gameState).toBe("playing");
    expect(after.health).toBe(after.maxHealth);
    expect(after.asteroidsDestroyed).toBe(0);
    expect(after.activeAsteroids).toBe(0);
    expect(after.sessionId).toBe(before + 1);
  });

  it("tracks run start and end timestamps across restart", () => {
    const nowSpy = vi.spyOn(Date, "now");

    try {
      nowSpy.mockReturnValue(1000);
      useGameStore.getState().startGame();

      let state = useGameStore.getState();
      expect(state.runStartedAt).toBe(1000);
      expect(state.runEndedAt).toBeNull();

      nowSpy.mockReturnValue(2500);
      useGameStore.getState().takeDamage(1000);

      state = useGameStore.getState();
      expect(state.gameState).toBe("gameover");
      expect(state.runEndedAt).toBe(2500);

      nowSpy.mockReturnValue(4000);
      useGameStore.getState().restartGame();

      state = useGameStore.getState();
      expect(state.runStartedAt).toBe(4000);
      expect(state.runEndedAt).toBeNull();
    } finally {
      nowSpy.mockRestore();
    }
  });
});

describe("gameStore camera settings", () => {
  it("defaults to cinematic mode and reducedMotion off", () => {
    const state = useGameStore.getState();
    expect(state.cameraMode).toBe("cinematic");
    expect(state.reducedMotion).toBe(false);
  });

  it("toggleCameraMode switches between cinematic and static", () => {
    useGameStore.getState().toggleCameraMode();
    expect(useGameStore.getState().cameraMode).toBe("static");

    useGameStore.getState().toggleCameraMode();
    expect(useGameStore.getState().cameraMode).toBe("cinematic");
  });

  it("toggleReducedMotion flips the reducedMotion flag", () => {
    useGameStore.getState().toggleReducedMotion();
    expect(useGameStore.getState().reducedMotion).toBe(true);

    useGameStore.getState().toggleReducedMotion();
    expect(useGameStore.getState().reducedMotion).toBe(false);
  });

  it("camera settings persist across game state changes", () => {
    useGameStore.getState().toggleCameraMode();
    useGameStore.getState().toggleReducedMotion();

    useGameStore.getState().startGame();
    const state = useGameStore.getState();
    expect(state.cameraMode).toBe("static");
    expect(state.reducedMotion).toBe(true);
  });

  it("startGame resets the DoF focus distance to the default value", () => {
    useGameStore.setState({ dofFocusDistance: 0.12 });

    useGameStore.getState().startGame();

    expect(useGameStore.getState().dofFocusDistance).toBe(0.032);
  });
});

describe("gameStore state updaters", () => {
  it("incrementDestroyed increases asteroidsDestroyed count", () => {
    const before = useGameStore.getState().asteroidsDestroyed;
    useGameStore.getState().incrementDestroyed();
    expect(useGameStore.getState().asteroidsDestroyed).toBe(before + 1);
  });

  it("setActiveAsteroids sets the activeAsteroids count", () => {
    useGameStore.getState().setActiveAsteroids(42);
    expect(useGameStore.getState().activeAsteroids).toBe(42);
  });
});

describe("gameStore cinematic indicator", () => {
  it("defaults showCinematicIndicator to true", () => {
    expect(useGameStore.getState().showCinematicIndicator).toBe(true);
  });

  it("toggleCinematicIndicator flips the flag", () => {
    useGameStore.getState().toggleCinematicIndicator();
    expect(useGameStore.getState().showCinematicIndicator).toBe(false);

    useGameStore.getState().toggleCinematicIndicator();
    expect(useGameStore.getState().showCinematicIndicator).toBe(true);
  });

  it("inCinematicTransition defaults to false", () => {
    expect(useGameStore.getState().inCinematicTransition).toBe(false);
  });

  it("setCinematicTransition updates the inCinematicTransition flag", () => {
    useGameStore.getState().setCinematicTransition(true);
    expect(useGameStore.getState().inCinematicTransition).toBe(true);

    useGameStore.getState().setCinematicTransition(false);
    expect(useGameStore.getState().inCinematicTransition).toBe(false);
  });

  it("showCinematicIndicator persists across game state changes", () => {
    useGameStore.getState().toggleCinematicIndicator();
    expect(useGameStore.getState().showCinematicIndicator).toBe(false);

    useGameStore.getState().startGame();
    expect(useGameStore.getState().showCinematicIndicator).toBe(false);
  });

  it("follows the OS motion preference until the player chooses", () => {
    useGameStore.getState().setReducedMotionFromMedia(true);
    expect(useGameStore.getState().reducedMotion).toBe(true);

    useGameStore.getState().toggleReducedMotion();
    expect(useGameStore.getState().reducedMotion).toBe(false);
    expect(useGameStore.getState().reducedMotionOverride).toBe(false);
  });

  it("keeps an explicit motion choice when the OS preference changes", () => {
    useGameStore.getState().setReducedMotionFromMedia(true);
    useGameStore.getState().toggleReducedMotion();

    useGameStore.getState().setReducedMotionFromMedia(true);
    expect(useGameStore.getState().reducedMotion).toBe(false);
  });
});

describe("gameStore wave state", () => {
  it("starts a run on wave 1 with a full quota and no breather", () => {
    useGameStore.getState().startGame();
    const state = useGameStore.getState();

    expect(state.wave).toBe(1);
    expect(state.waveSpawned).toBe(0);
    expect(state.waveQuota).toBe(quotaForWave(1));
    expect(state.waveBreatherRemaining).toBe(0);
  });

  it("tracks spawn progress within the wave and stops at the quota", () => {
    useGameStore.getState().startGame();
    useGameStore.getState().recordWaveSpawn();
    expect(useGameStore.getState().waveSpawned).toBe(1);

    useGameStore.setState({ waveSpawned: useGameStore.getState().waveQuota });
    useGameStore.getState().recordWaveSpawn();
    expect(useGameStore.getState().waveSpawned).toBe(useGameStore.getState().waveQuota);
  });

  it("completes a wave on quota with a breather and a health bonus", () => {
    useGameStore.getState().startGame();
    useGameStore.setState({ health: 20, waveSpawned: useGameStore.getState().waveQuota });
    useGameStore.getState().completeWave();

    const state = useGameStore.getState();
    expect(state.waveBreatherRemaining).toBe(WAVE_BREATHER_SECONDS);
    expect(state.health).toBe(20 + WAVE_CLEAR_HEALTH_BONUS);
  });

  it("caps the wave-clear bonus at max health", () => {
    useGameStore.getState().startGame();
    useGameStore.setState({
      health: useGameStore.getState().maxHealth - 1,
      waveSpawned: useGameStore.getState().waveQuota,
    });
    useGameStore.getState().completeWave();

    expect(useGameStore.getState().health).toBe(useGameStore.getState().maxHealth);
  });

  it("does not complete a wave before its quota has spawned", () => {
    useGameStore.getState().startGame();
    useGameStore.getState().completeWave();

    expect(useGameStore.getState().waveBreatherRemaining).toBe(0);
  });

  it("does not apply the completion bonus twice", () => {
    useGameStore.getState().startGame();
    useGameStore.setState({ health: 50, waveSpawned: useGameStore.getState().waveQuota });
    useGameStore.getState().completeWave();
    useGameStore.getState().completeWave();

    expect(useGameStore.getState().health).toBe(50 + WAVE_CLEAR_HEALTH_BONUS);
  });

  it("counts the breather down and begins the next wave", () => {
    useGameStore.getState().startGame();
    useGameStore.setState({ waveSpawned: useGameStore.getState().waveQuota });
    useGameStore.getState().completeWave();
    useGameStore.getState().setWaveBreatherRemaining(2);
    expect(useGameStore.getState().waveBreatherRemaining).toBe(2);

    useGameStore.getState().setWaveBreatherRemaining(0);
    useGameStore.getState().beginNextWave();

    const state = useGameStore.getState();
    expect(state.wave).toBe(2);
    expect(state.waveSpawned).toBe(0);
    expect(state.waveQuota).toBe(quotaForWave(2));
    expect(state.waveBreatherRemaining).toBe(0);
  });

  it("never stores a negative breather", () => {
    useGameStore.getState().setWaveBreatherRemaining(-1);
    expect(useGameStore.getState().waveBreatherRemaining).toBe(0);
  });

  it("resets wave progress on restart", () => {
    useGameStore.getState().startGame();
    useGameStore.setState({ wave: 7, waveSpawned: 3, waveBreatherRemaining: 2 });

    useGameStore.getState().restartGame();

    const state = useGameStore.getState();
    expect(state.wave).toBe(1);
    expect(state.waveSpawned).toBe(0);
    expect(state.waveQuota).toBe(quotaForWave(1));
    expect(state.waveBreatherRemaining).toBe(0);
  });
});
