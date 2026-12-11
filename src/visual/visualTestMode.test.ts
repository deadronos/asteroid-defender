import { describe, expect, it } from "vitest";
import { createVisualTestAsteroids, parseVisualTestConfig } from "./visualTestMode";

describe("parseVisualTestConfig", () => {
  it("returns null unless visual=1 is present", () => {
    expect(parseVisualTestConfig("?scene=playing&quality=full")).toBeNull();
  });

  it("defaults to a still menu", () => {
    expect(parseVisualTestConfig("?visual=1")).toEqual({
      scene: "menu",
      quality: "reduced",
      camera: "static",
      asteroids: 0,
      frames: 120,
      seed: 177,
    });
  });

  it("reads every override", () => {
    expect(
      parseVisualTestConfig(
        "?visual=1&scene=playing&quality=full&camera=cinematic&asteroids=20&frames=220&seed=42",
      ),
    ).toEqual({
      scene: "playing",
      quality: "full",
      camera: "cinematic",
      asteroids: 20,
      frames: 220,
      seed: 42,
    });
  });

  it("falls back on unknown or invalid values", () => {
    expect(
      parseVisualTestConfig("?visual=1&quality=ultra&camera=drone&asteroids=-3"),
    ).toMatchObject({
      quality: "reduced",
      camera: "static",
      asteroids: 0,
    });
    expect(parseVisualTestConfig("?visual=1&frames=0")?.frames).toBe(1);
    expect(parseVisualTestConfig("?visual=1&seed=nope")?.seed).toBe(177);
  });
});

describe("createVisualTestAsteroids", () => {
  it("is deterministic and cycles through the asteroid types", () => {
    const first = createVisualTestAsteroids(6);
    const second = createVisualTestAsteroids(6);

    expect(first.map((spawn) => spawn.pos)).toEqual(second.map((spawn) => spawn.pos));
    expect(first.map((spawn) => spawn.type)).toEqual([
      "swarmer",
      "tank",
      "splitter",
      "swarmer",
      "tank",
      "splitter",
    ]);
  });

  it("spreads positions on a shell away from the platform", () => {
    for (const spawn of createVisualTestAsteroids(20)) {
      const [x, y, z] = spawn.pos;
      expect(Math.hypot(x, z)).toBeGreaterThan(21);
      expect(Math.abs(y)).toBeLessThanOrEqual(11);
    }
  });
});
