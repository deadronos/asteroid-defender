import { useEffect, useRef } from "react";
import useGameStore from "../store/gameStore";
import { useAudioStore } from "./audioStore";
import { getAudioEngine } from "./engine";
import { emitGameAudioEvent } from "./gameAudio";

const LOW_HEALTH_FRACTION = 0.3;
const LOW_HEALTH_INTERVAL_MS = 1200;

/**
 * Bridges the game state to the audio engine: unlocks sound on the first user
 * gesture, runs the ambient drone only during a live run, and plays the
 * transition and low-health cues. Discrete combat sounds are emitted at their
 * source (turret fire, asteroid destruction).
 */
export default function AudioDirector() {
  const gameState = useGameStore((state) => state.gameState);
  const health = useGameStore((state) => state.health);
  const maxHealth = useGameStore((state) => state.maxHealth);
  const muted = useAudioStore((state) => state.muted);
  const volume = useAudioStore((state) => state.volume);
  const previousGameState = useRef(gameState);

  // Autoplay policy: the AudioContext may only start from a user gesture.
  useEffect(() => {
    const unlock = () => getAudioEngine().unlock();
    const handlePointerDown = (event: PointerEvent) => {
      unlock();
      const target = event.target instanceof Element ? event.target.closest("button") : null;
      if (target) emitGameAudioEvent({ type: "uiClick" });
    };
    const handleKeyDown = () => unlock();

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Keep the engine in sync with the persisted settings.
  useEffect(() => {
    const engine = getAudioEngine();
    engine.setMuted(muted);
    engine.setVolume(volume);
  }, [muted, volume]);

  // Ambient drone only while a run is live and sound is on.
  useEffect(() => {
    const engine = getAudioEngine();
    if (gameState === "playing" && !muted) {
      engine.startAmbient();
    } else {
      engine.stopAmbient();
    }
  }, [gameState, muted]);

  // Pause/resume/game-over cues for state transitions.
  useEffect(() => {
    const previous = previousGameState.current;
    previousGameState.current = gameState;
    if (previous === gameState) return;

    if (previous === "playing" && gameState === "paused") {
      emitGameAudioEvent({ type: "paused" });
    } else if (previous === "paused" && gameState === "playing") {
      emitGameAudioEvent({ type: "resumed" });
    } else if (gameState === "gameover") {
      emitGameAudioEvent({ type: "gameOver" });
    }
  }, [gameState]);

  // Pulsing warning while the base is critical.
  const lowHealth =
    gameState === "playing" && health > 0 && health <= maxHealth * LOW_HEALTH_FRACTION;

  useEffect(() => {
    if (!lowHealth) return;

    const timer = window.setInterval(() => {
      emitGameAudioEvent({ type: "lowHealth" });
    }, LOW_HEALTH_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [lowHealth]);

  return null;
}
