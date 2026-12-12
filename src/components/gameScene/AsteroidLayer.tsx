import { memo, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import Asteroid from "../Asteroid";
import { usePoolStore } from "../../store/poolStore";
import type { AsteroidType } from "../../ecs/world";
import { enqueueAsteroidFragment } from "../../ecs/asteroidSpawnQueue";
import useGameStore from "../../store/gameStore";
import { markTelemetry } from "../../telemetry/runtime";
import { getLoadTier } from "../../utils/asteroidVisualQuality";
import type { EffectsQuality } from "../../utils/visualQuality";
import { emitGameAudioEvent } from "../../audio/gameAudio";

interface AsteroidLayerProps {
  effectsQuality: EffectsQuality;
  onShieldImpact?: (pos: [number, number, number]) => void;
}

const AsteroidLayer = memo(function AsteroidLayer({
  effectsQuality,
  onShieldImpact,
}: AsteroidLayerProps) {
  const asteroids = usePoolStore(useShallow((s) => s.asteroids));
  // Subscribe to the tier, not the raw count: the selector returns the same
  // number for every count within a band, so spawns and deaths only re-render
  // the slots whose copy-on-write entry actually changed (#173).
  const loadTier = usePoolStore((s) => getLoadTier(s.activeAsteroidCount));

  const handleDestroy = useCallback(
    (
      id: string,
      pos: [number, number, number],
      isHit: boolean,
      type: AsteroidType,
      damage: number,
      lastHitBy: string | null,
    ) => {
      markTelemetry("asteroids:destroy", { type, baseHit: isHit, lastHitBy });

      const store = usePoolStore.getState();
      // Read the wave stat multiplier before the slot is deactivated so
      // splitter fragments inherit their parent's wave stats.
      const slotIndex = store.asteroidIdToIndex.get(id);
      const statScale = slotIndex === undefined ? 1 : (store.asteroids[slotIndex].statScale ?? 1);
      store.deactivateAsteroid(id);

      if (!isHit) {
        useGameStore.getState().incrementDestroyed();
      } else {
        emitGameAudioEvent({ type: "shieldHit", x: pos[0] });
        useGameStore.getState().takeDamage(damage);
        onShieldImpact?.(pos);
      }

      store.triggerExplosion(pos, type);
      emitGameAudioEvent({ type: "asteroidDestroyed", x: pos[0] });

      if (type === "splitter" && !isHit) {
        // Route fragments through the spawn queue so they share the
        // same backpressure, telemetry, and starvation reporting as
        // regular spawns. Composition comes from ASTEROID_CONFIGS[type].
        enqueueAsteroidFragment(pos, type, statScale);
      }
    },
    [onShieldImpact],
  );

  return (
    <>
      {asteroids.map((ast) => (
        <Asteroid
          key={ast.id}
          id={ast.id}
          startPos={ast.pos}
          type={ast.type}
          active={ast.active}
          healthScale={ast.healthScale}
          statScale={ast.statScale}
          effectsQuality={effectsQuality}
          loadTier={loadTier}
          onDestroy={handleDestroy}
        />
      ))}
    </>
  );
});

export default AsteroidLayer;
