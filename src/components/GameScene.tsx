import { lazy, Suspense, useSyncExternalStore } from "react";
import CinematicCamera from "./CinematicCamera";
import Platform from "./Platform";
import Turret from "./Turret";
import AsteroidSpawner from "./AsteroidSpawner";
import type { EffectsQuality } from "../utils/visualQuality";
import { useShieldImpacts } from "./gameScene/useShieldImpacts";
import { ASTEROID_POOL_SIZE } from "../config/spawning";
import { SPAWN_RADIUS } from "../config/arena";
import { useAsteroidManager } from "./gameScene/useAsteroidManager";
import AsteroidLayer from "./gameScene/AsteroidLayer";
import ExplosionLayer from "./gameScene/ExplosionLayer";
import VisualTestDriver from "../visual/VisualTestDriver";
import {
  getVisualTestSceneRevision,
  isVisualTestMode,
  subscribeVisualTestScene,
} from "../visual/visualTestMode";

// Lazy-load the cosmetic background so core gameplay geometry renders first.
const SpaceBackground = lazy(() => import("./SpaceBackground"));

// Pool of pre-mounted Asteroid components. Inactive entries are parked off-screen
// so Rapier does not simulate them. The size lives in `config/spawning` so the
// spawner, pool, and store all agree on the cap; see Asteroid.tsx for a full
// explanation of the chosen per-component rendering strategy.
interface GameSceneProps {
  asteroidEffectsQuality: EffectsQuality;
  backgroundEffectsQuality: EffectsQuality;
  reducedMotion: boolean;
  /** Keys the scene subtree on restart; useAsteroidManager owns the session reset. */
  sessionId: number;
}

// The sun's shadow camera is an orthographic box centred on the arena, so its
// half-extent must cover the play volume or asteroids drop out of the shadow
// map before they can cast onto the platform. SPAWN_RADIUS is the shell where
// asteroids enter; the margin covers the largest body's radius (#174).
const SHADOW_CAMERA_EXTENT = SPAWN_RADIUS + 4;
// 2048 over an 88-unit frustum is ~0.04 world units per texel: sharp enough to
// read an asteroid silhouette, cheap enough for the full tier.
const SHADOW_MAP_SIZE = 2048;

const TURRET_CONFIGS = [
  {
    id: "t1",
    position: [5, 1, 0] as [number, number, number],
    rotation: [-Math.PI / 2, 0, 0] as [number, number, number],
  },
  {
    id: "t2",
    position: [-5, 1, 0] as [number, number, number],
    rotation: [-Math.PI / 2, 0, 0] as [number, number, number],
  },
  {
    id: "t3",
    position: [5, -1, 0] as [number, number, number],
    rotation: [Math.PI / 2, 0, 0] as [number, number, number],
  },
  {
    id: "t4",
    position: [-5, -1, 0] as [number, number, number],
    rotation: [Math.PI / 2, 0, 0] as [number, number, number],
  },
];

export default function GameScene({
  asteroidEffectsQuality,
  backgroundEffectsQuality,
  reducedMotion,
  sessionId,
}: GameSceneProps) {
  const { shieldImpacts, addShieldImpact } = useShieldImpacts();
  // Visual mode remounts the background once the pose frame is reached, so its
  // random field is drawn from a freshly seeded stream in one commit.
  const visualRevision = useSyncExternalStore(
    subscribeVisualTestScene,
    getVisualTestSceneRevision,
    () => 0,
  );

  // useAsteroidManager drives spawn queue draining and active count sync.
  // It does NOT render asteroids — that's AsteroidLayer's job.
  useAsteroidManager({
    poolSize: ASTEROID_POOL_SIZE,
  });

  return (
    <>
      <ambientLight intensity={0.3} />
      <directionalLight
        position={[10, 20, 10]}
        intensity={1.5}
        // Only the full tier gives asteroids a shadow-casting mesh, so skip the
        // shadow pass entirely on reduced/off (#174).
        castShadow={asteroidEffectsQuality === "full"}
        shadow-mapSize-width={SHADOW_MAP_SIZE}
        shadow-mapSize-height={SHADOW_MAP_SIZE}
        shadow-camera-left={-SHADOW_CAMERA_EXTENT}
        shadow-camera-right={SHADOW_CAMERA_EXTENT}
        shadow-camera-top={SHADOW_CAMERA_EXTENT}
        shadow-camera-bottom={-SHADOW_CAMERA_EXTENT}
        shadow-camera-near={1}
        shadow-camera-far={100}
      />
      <Suspense fallback={null}>
        <SpaceBackground
          key={`space-background-${visualRevision}`}
          quality={backgroundEffectsQuality}
          reducedMotion={reducedMotion}
        />
      </Suspense>
      <CinematicCamera />
      {isVisualTestMode() && <VisualTestDriver />}

      <group key={sessionId}>
        <AsteroidSpawner />

        <Platform shieldImpacts={shieldImpacts} />

        {TURRET_CONFIGS.map((config) => (
          <Turret key={config.id} {...config} />
        ))}

        <AsteroidLayer effectsQuality={asteroidEffectsQuality} onShieldImpact={addShieldImpact} />
        <ExplosionLayer />
      </group>
    </>
  );
}
