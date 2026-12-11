import { describe, expect, it } from "vite-plus/test";
import {
  PLATFORM_HALF_HEIGHT,
  PLATFORM_RADIUS,
  SHIELD_GROUP_OFFSET,
  projectToHull,
  worldToShieldRippleSpace,
} from "./shieldImpact";

describe("worldToShieldRippleSpace (#197)", () => {
  it("removes the shield group offset from a world impact", () => {
    const worldImpact: [number, number, number] = [0, 0.3, 12];
    expect(worldToShieldRippleSpace(worldImpact)).toEqual([
      0 - SHIELD_GROUP_OFFSET[0],
      0.3 - SHIELD_GROUP_OFFSET[1],
      12 - SHIELD_GROUP_OFFSET[2],
    ]);
  });

  it("maps the shield group origin to the parent-space origin", () => {
    expect(worldToShieldRippleSpace(SHIELD_GROUP_OFFSET)).toEqual([0, 0, 0]);
  });
});

describe("projectToHull (#197)", () => {
  it("puts a rim impact on the side wall with a radial normal", () => {
    const { point, normal } = projectToHull([0, 0.3, 14]);

    expect(point[0]).toBeCloseTo(0);
    expect(point[1]).toBeCloseTo(0.3);
    expect(point[2]).toBeCloseTo(PLATFORM_RADIUS);
    expect(normal[0]).toBeCloseTo(0);
    expect(normal[1]).toBeCloseTo(0);
    expect(normal[2]).toBeCloseTo(1);
  });

  it("keeps a below-deck rim impact on the hull instead of inside it", () => {
    const { point, normal } = projectToHull([13, -0.5, 0]);

    expect(point[0]).toBeCloseTo(PLATFORM_RADIUS);
    expect(point[1]).toBeCloseTo(-0.5);
    expect(point[2]).toBeCloseTo(0);
    expect(normal[0]).toBeCloseTo(1);
    expect(normal[1]).toBeCloseTo(0);
    expect(normal[2]).toBeCloseTo(0);
  });

  it("puts a deck impact on the top cap facing up", () => {
    const { point, normal } = projectToHull([5, 1.8, 5]);

    expect(point).toEqual([5, PLATFORM_HALF_HEIGHT, 5]);
    expect(normal).toEqual([0, 1, 0]);
  });

  it("puts an underside impact on the bottom cap facing down", () => {
    const { point, normal } = projectToHull([5, -1.8, 5]);

    expect(point).toEqual([5, -PLATFORM_HALF_HEIGHT, 5]);
    expect(normal).toEqual([0, -1, 0]);
  });

  it("blends the normal on the top rim edge", () => {
    const { point, normal } = projectToHull([13, 1.5, 0]);

    expect(point).toEqual([PLATFORM_RADIUS, PLATFORM_HALF_HEIGHT, 0]);
    // A blend of the radial and cap directions, normalised: [1, 0.5, 0].
    expect(normal[0]).toBeCloseTo(2 / Math.sqrt(5));
    expect(normal[1]).toBeCloseTo(1 / Math.sqrt(5));
    expect(normal[2]).toBeCloseTo(0);
  });

  it("faces the impact from any side of the hull", () => {
    const { point, normal } = projectToHull([0, 0, -14]);

    expect(point[0]).toBeCloseTo(0);
    expect(point[1]).toBeCloseTo(0);
    expect(point[2]).toBeCloseTo(-PLATFORM_RADIUS);
    expect(normal).toEqual([0, 0, -1]);
  });
});
