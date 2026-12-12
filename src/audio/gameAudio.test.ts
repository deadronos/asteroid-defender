import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import useGameStore from "../store/gameStore";
import { SPAWN_RADIUS } from "../config/arena";
import { emitGameAudioEvent, panFromX } from "./gameAudio";

const initialGameState = useGameStore.getInitialState();
const engine = { play: vi.fn() };

beforeEach(() => {
  useGameStore.setState(initialGameState, true);
  engine.play.mockClear();
});

const playedSounds = () => engine.play.mock.calls.map(([name]) => name);

describe("game audio event mapping", () => {
  it("maps each gameplay event to its sound", () => {
    useGameStore.setState({ gameState: "playing" });

    emitGameAudioEvent({ type: "laserFired", x: 0 }, engine);
    emitGameAudioEvent({ type: "asteroidDestroyed", x: 0 }, engine);
    emitGameAudioEvent({ type: "shieldHit", x: 0 }, engine);
    emitGameAudioEvent({ type: "lowHealth" }, engine);

    expect(playedSounds()).toEqual(["laser", "explosion", "shieldImpact", "lowHealth"]);
  });

  it("maps each UI event to its sound", () => {
    emitGameAudioEvent({ type: "paused" }, engine);
    emitGameAudioEvent({ type: "resumed" }, engine);
    emitGameAudioEvent({ type: "gameOver" }, engine);
    emitGameAudioEvent({ type: "uiClick" }, engine);

    expect(playedSounds()).toEqual(["uiPause", "uiResume", "gameOver", "uiClick"]);
  });

  it("stays silent on the menu and while paused", () => {
    for (const gameState of ["menu", "paused"] as const) {
      useGameStore.setState({ gameState });

      emitGameAudioEvent({ type: "laserFired", x: 0 }, engine);
      emitGameAudioEvent({ type: "asteroidDestroyed", x: 0 }, engine);
      emitGameAudioEvent({ type: "shieldHit", x: 0 }, engine);
      emitGameAudioEvent({ type: "lowHealth" }, engine);
    }

    expect(engine.play).not.toHaveBeenCalled();
  });

  it("still plays the explosion that ends the run", () => {
    useGameStore.setState({ gameState: "gameover" });

    emitGameAudioEvent({ type: "asteroidDestroyed", x: 0 }, engine);

    expect(playedSounds()).toEqual(["explosion"]);
  });

  it("pans sounds by arena position", () => {
    useGameStore.setState({ gameState: "playing" });

    emitGameAudioEvent({ type: "laserFired", x: SPAWN_RADIUS }, engine);
    emitGameAudioEvent({ type: "laserFired", x: -SPAWN_RADIUS }, engine);

    expect(engine.play).toHaveBeenNthCalledWith(1, "laser", { pan: 1 });
    expect(engine.play).toHaveBeenNthCalledWith(2, "laser", { pan: -1 });
  });
});

describe("panFromX", () => {
  it("clamps to the stereo field", () => {
    expect(panFromX(0)).toBe(0);
    expect(panFromX(SPAWN_RADIUS / 2)).toBe(0.5);
    expect(panFromX(SPAWN_RADIUS * 5)).toBe(1);
    expect(panFromX(-SPAWN_RADIUS * 5)).toBe(-1);
  });
});
