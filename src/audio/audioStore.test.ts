// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { useAudioStore } from "./audioStore";
import {
  AUDIO_MUTED_STORAGE_KEY,
  loadMutedSetting,
  loadVolumeSetting,
  saveMutedSetting,
} from "./settings";
import { getSecureItem } from "../utils/storage";

beforeEach(() => {
  localStorage.clear();
  useAudioStore.setState(useAudioStore.getInitialState(), true);
});

describe("audio settings", () => {
  it("persists the mute flag across reloads", () => {
    expect(loadMutedSetting()).toBe(false);

    useAudioStore.getState().setMuted(true);

    expect(useAudioStore.getState().muted).toBe(true);
    expect(getSecureItem(AUDIO_MUTED_STORAGE_KEY)).toBe("true");
    expect(loadMutedSetting()).toBe(true);

    useAudioStore.getState().toggleMuted();

    expect(useAudioStore.getState().muted).toBe(false);
    expect(loadMutedSetting()).toBe(false);
  });

  it("restores a saved mute flag", () => {
    saveMutedSetting(true);

    expect(loadMutedSetting()).toBe(true);
  });

  it("persists the master volume", () => {
    useAudioStore.getState().setVolume(0.4);

    expect(useAudioStore.getState().volume).toBe(0.4);
    expect(loadVolumeSetting()).toBe(0.4);
  });

  it("clamps the master volume to [0, 1]", () => {
    useAudioStore.getState().setVolume(4);

    expect(useAudioStore.getState().volume).toBe(1);
  });
});
