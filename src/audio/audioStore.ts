import { create } from "zustand";
import { getAudioEngine } from "./engine";
import {
  loadMutedSetting,
  loadVolumeSetting,
  saveMutedSetting,
  saveVolumeSetting,
} from "./settings";

const DEFAULT_VOLUME = 0.7;

interface AudioState {
  muted: boolean;
  volume: number;
  toggleMuted: () => void;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
}

/**
 * UI-facing audio settings. The engine is the single source of truth for how
 * the sound graph is configured; this store mirrors it so React controls can
 * render the mute state and persists changes across reloads.
 */
export const useAudioStore = create<AudioState>((set, get) => ({
  muted: loadMutedSetting(),
  volume: loadVolumeSetting() ?? DEFAULT_VOLUME,

  toggleMuted: () => get().setMuted(!get().muted),

  setMuted: (muted) => {
    set({ muted });
    getAudioEngine().setMuted(muted);
    saveMutedSetting(muted);
  },

  setVolume: (volume) => {
    const clamped = Math.min(Math.max(volume, 0), 1);
    set({ volume: clamped });
    getAudioEngine().setVolume(clamped);
    saveVolumeSetting(clamped);
  },
}));
