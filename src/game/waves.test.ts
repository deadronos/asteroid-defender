import { describe, expect, it } from "vite-plus/test";
import {
  WAVE_BASE_QUOTA,
  WAVE_BREATHER_SECONDS,
  WAVE_CLEAR_HEALTH_BONUS,
  WAVE_QUOTA_GROWTH,
  WAVE_STAT_GROWTH,
} from "../config/waves";
import {
  applyWaveClearBonus,
  compositionForWave,
  isWaveCleared,
  pickWaveAsteroidType,
  quotaForWave,
  statScaleForWave,
  tickBreather,
} from "./waves";

describe("quotaForWave", () => {
  it("starts at the base quota and grows every wave", () => {
    expect(quotaForWave(1)).toBe(WAVE_BASE_QUOTA);
    expect(quotaForWave(2)).toBe(WAVE_BASE_QUOTA + WAVE_QUOTA_GROWTH);
    expect(quotaForWave(10)).toBeGreaterThan(quotaForWave(9));
  });

  it("treats wave 0 or negative as the first wave", () => {
    expect(quotaForWave(0)).toBe(WAVE_BASE_QUOTA);
    expect(quotaForWave(-3)).toBe(WAVE_BASE_QUOTA);
  });
});

describe("statScaleForWave", () => {
  it("leaves wave 1 at the base stats", () => {
    expect(statScaleForWave(1)).toBe(1);
  });

  it("adds the configured growth per wave", () => {
    expect(statScaleForWave(2)).toBeCloseTo(1 + WAVE_STAT_GROWTH);
    expect(statScaleForWave(11)).toBeCloseTo(1 + WAVE_STAT_GROWTH * 10);
  });

  it("never decreases as waves advance", () => {
    for (let wave = 2; wave <= 20; wave++) {
      expect(statScaleForWave(wave)).toBeGreaterThan(statScaleForWave(wave - 1));
    }
  });
});

describe("compositionForWave", () => {
  it("keeps the historical 50/25/25 mix on wave 1", () => {
    const mix = compositionForWave(1);
    expect(mix.swarmer).toBeCloseTo(0.5);
    expect(mix.tank).toBeCloseTo(0.25);
    expect(mix.splitter).toBeCloseTo(0.25);
  });

  it("weights tanks and splitters above swarmers in later waves", () => {
    const mix = compositionForWave(12);
    expect(mix.swarmer).toBeLessThan(0.5);
    expect(mix.tank).toBeGreaterThan(mix.swarmer);
    expect(mix.splitter).toBeGreaterThan(0.25);
  });

  it("always sums to one and keeps swarmers in the mix", () => {
    for (const wave of [1, 5, 20, 100]) {
      const mix = compositionForWave(wave);
      expect(mix.swarmer + mix.tank + mix.splitter).toBeCloseTo(1);
      expect(mix.swarmer).toBeGreaterThan(0);
    }
  });
});

describe("pickWaveAsteroidType", () => {
  it("maps rolls to classes in weight order", () => {
    const mix = compositionForWave(6);
    expect(pickWaveAsteroidType(6, 0)).toBe("swarmer");
    expect(pickWaveAsteroidType(6, mix.swarmer - 0.001)).toBe("swarmer");
    expect(pickWaveAsteroidType(6, mix.swarmer + 0.001)).toBe("tank");
    expect(pickWaveAsteroidType(6, mix.swarmer + mix.tank + 0.001)).toBe("splitter");
    expect(pickWaveAsteroidType(6, 0.999999)).toBe("splitter");
  });
});

describe("isWaveCleared", () => {
  it("is false until the whole quota has spawned", () => {
    expect(isWaveCleared(3, 8, 0, 0)).toBe(false);
  });

  it("is false while asteroids or queued spawns remain", () => {
    expect(isWaveCleared(8, 8, 2, 0)).toBe(false);
    expect(isWaveCleared(8, 8, 0, 1)).toBe(false);
  });

  it("is true once the quota spawned and the arena is empty", () => {
    expect(isWaveCleared(8, 8, 0, 0)).toBe(true);
    expect(isWaveCleared(9, 8, 0, 0)).toBe(true);
  });
});

describe("tickBreather", () => {
  it("counts down with the frame delta", () => {
    expect(tickBreather(WAVE_BREATHER_SECONDS, 1.5)).toBeCloseTo(WAVE_BREATHER_SECONDS - 1.5);
  });

  it("never goes below zero", () => {
    expect(tickBreather(0.2, 1)).toBe(0);
    expect(tickBreather(0, 1)).toBe(0);
  });
});

describe("applyWaveClearBonus", () => {
  it("restores the configured health", () => {
    expect(applyWaveClearBonus(40, 100)).toBe(40 + WAVE_CLEAR_HEALTH_BONUS);
  });

  it("never exceeds max health", () => {
    expect(applyWaveClearBonus(95, 100)).toBe(100);
    expect(applyWaveClearBonus(100, 100)).toBe(100);
  });
});
