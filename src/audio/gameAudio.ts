/**
 * Maps game events to sounds.
 *
 * Gameplay sounds are gated on the run state so nothing fires on the menu or
 * while paused. UI sounds (pause, resume, game over, clicks) are not gated:
 * they only happen in response to the state transitions that produce them.
 */
import useGameStore from "../store/gameStore";
import { SPAWN_RADIUS } from "../config/arena";
import { getAudioEngine, type AudioEngine } from "./engine";

export type GameAudioEvent =
  | { type: "laserFired"; x: number }
  | { type: "asteroidDestroyed"; x: number }
  | { type: "shieldHit"; x: number }
  | { type: "lowHealth" }
  | { type: "paused" }
  | { type: "resumed" }
  | { type: "gameOver" }
  | { type: "uiClick" };

type PlayableEngine = Pick<AudioEngine, "play">;

/** Cheap stereo placement: arena x maps to the stereo field. */
export function panFromX(x: number): number {
  return Math.min(Math.max(x / SPAWN_RADIUS, -1), 1);
}

export function emitGameAudioEvent(
  event: GameAudioEvent,
  engine: PlayableEngine = getAudioEngine(),
): void {
  const { gameState } = useGameStore.getState();

  switch (event.type) {
    case "laserFired":
      if (gameState !== "playing") return;
      engine.play("laser", { pan: panFromX(event.x) });
      return;

    case "asteroidDestroyed":
      // Allowed after game over: the killing blow should still be heard.
      if (gameState === "menu" || gameState === "paused") return;
      engine.play("explosion", { pan: panFromX(event.x) });
      return;

    case "shieldHit":
      if (gameState !== "playing") return;
      engine.play("shieldImpact", { pan: panFromX(event.x) });
      return;

    case "lowHealth":
      if (gameState !== "playing") return;
      engine.play("lowHealth");
      return;

    case "paused":
      engine.play("uiPause");
      return;

    case "resumed":
      engine.play("uiResume");
      return;

    case "gameOver":
      engine.play("gameOver");
      return;

    case "uiClick":
      engine.play("uiClick");
      return;
  }
}
