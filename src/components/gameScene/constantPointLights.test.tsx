import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { act } from "react";
import * as THREE from "three";
import ExplosionLayer from "./ExplosionLayer";
import Turret from "../Turret";
import { ECS } from "../../ecs/world";
import { usePoolStore } from "../../store/poolStore";
import useGameStore from "../../store/gameStore";
import { EXPLOSION_POOL_SIZE } from "../../config/spawning";

// Lets act() flush updates and warn about updates outside it; vite-plus does not set it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const mounted: Renderer[] = [];

const TURRET_CONFIGS = [
  { id: "t1", position: [5, 1, 0], rotation: [-Math.PI / 2, 0, 0] },
  { id: "t2", position: [-5, 1, 0], rotation: [-Math.PI / 2, 0, 0] },
  { id: "t3", position: [5, -1, 0], rotation: [Math.PI / 2, 0, 0] },
  { id: "t4", position: [-5, -1, 0], rotation: [Math.PI / 2, 0, 0] },
] as const;

const TURRET_LIGHT_COUNT = TURRET_CONFIGS.length * 2;

/**
 * Point lights three.js actually counts: the light and every ancestor must be
 * visible. This is the number the shader program key depends on (#217).
 */
const enabledPointLights = (renderer: Renderer) =>
  renderer.scene
    .findAll((node) => node.type === "PointLight")
    .filter((node) => {
      let object: THREE.Object3D | null = node.instance;
      while (object) {
        if (!object.visible) return false;
        object = object.parent;
      }
      return true;
    })
    .map((node) => node.instance as THREE.PointLight);

const enabledLightCount = (renderer: Renderer) => enabledPointLights(renderer).length;

const litLightCount = (renderer: Renderer) =>
  enabledPointLights(renderer).filter((light) => light.intensity > 0).length;

const triggerExplosions = (count: number) => {
  act(() => {
    for (let i = 0; i < count; i++) {
      usePoolStore.getState().triggerExplosion([i, 0, 0], "swarmer");
    }
  });
};

async function advance(renderer: Renderer, frames: number) {
  await act(async () => {
    await renderer.advanceFrames(frames, 1 / 60);
  });
}

async function mountScene() {
  const renderer = await ReactThreeTestRenderer.create(
    <>
      {TURRET_CONFIGS.map((config) => (
        <Turret
          key={config.id}
          id={config.id}
          position={[...config.position]}
          rotation={[...config.rotation]}
        />
      ))}
      <ExplosionLayer />
    </>,
  );
  mounted.push(renderer);
  return renderer;
}

beforeEach(() => {
  ECS.clear();
  usePoolStore.getState().resetPools(60);
  useGameStore.setState({ gameState: "playing" });
});

afterEach(async () => {
  await Promise.all(mounted.splice(0).map((renderer) => renderer.unmount()));
});

describe("point-light count stays constant (#217)", () => {
  it("keeps every pooled light enabled across explosion churn, lighting only active blasts", async () => {
    const renderer = await mountScene();

    // Every explosion slot and turret light is mounted and enabled while idle.
    expect(enabledLightCount(renderer)).toBe(EXPLOSION_POOL_SIZE + TURRET_LIGHT_COUNT);
    expect(litLightCount(renderer)).toBe(0);

    triggerExplosions(5);
    await advance(renderer, 2);
    expect(enabledLightCount(renderer)).toBe(EXPLOSION_POOL_SIZE + TURRET_LIGHT_COUNT);
    expect(litLightCount(renderer)).toBe(5);

    // A full-arena burst must not change the count either.
    triggerExplosions(EXPLOSION_POOL_SIZE - 5);
    await advance(renderer, 2);
    expect(enabledLightCount(renderer)).toBe(EXPLOSION_POOL_SIZE + TURRET_LIGHT_COUNT);
    expect(litLightCount(renderer)).toBe(EXPLOSION_POOL_SIZE);

    // Explosions live about 0.6s; once they finish the lights stay enabled but dark.
    await advance(renderer, 60);
    expect(usePoolStore.getState().explosions.filter((slot) => slot.active)).toHaveLength(0);
    expect(enabledLightCount(renderer)).toBe(EXPLOSION_POOL_SIZE + TURRET_LIGHT_COUNT);
    expect(litLightCount(renderer)).toBe(0);
  }, 20000);

  it("keeps turret lights enabled when the turrets acquire and lose a target", async () => {
    const renderer = await mountScene();
    const baseline = EXPLOSION_POOL_SIZE + TURRET_LIGHT_COUNT;

    expect(enabledLightCount(renderer)).toBe(baseline);
    expect(litLightCount(renderer)).toBe(0);

    // A bottom-hemisphere asteroid within range makes the bottom turrets fire.
    const target = ECS.add({
      id: "target",
      isAsteroid: true,
      position: new THREE.Vector3(0, 0, 10),
      health: 100000,
    });
    await advance(renderer, 2);
    expect(enabledLightCount(renderer)).toBe(baseline);
    expect(litLightCount(renderer)).toBeGreaterThan(0);

    ECS.remove(target);
    await advance(renderer, 2);
    expect(enabledLightCount(renderer)).toBe(baseline);
    expect(litLightCount(renderer)).toBe(0);
  }, 20000);
});
