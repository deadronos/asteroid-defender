import { getSecureItem, setSecureItem } from "../utils/storage";

export const AUDIO_MUTED_STORAGE_KEY = "asteroid-defender:audio-muted-v1";
export const AUDIO_VOLUME_STORAGE_KEY = "asteroid-defender:audio-volume-v1";

/** Reads the persisted mute flag, defaulting to sound on when storage is unavailable. */
export function loadMutedSetting(): boolean {
  try {
    return getSecureItem(AUDIO_MUTED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveMutedSetting(muted: boolean): void {
  try {
    setSecureItem(AUDIO_MUTED_STORAGE_KEY, String(muted));
  } catch {
    // Storage can be unavailable (private mode, quota); the setting still applies this session.
  }
}

/** Reads the persisted master volume in [0, 1]. */
export function loadVolumeSetting(): number | null {
  try {
    const stored = getSecureItem(AUDIO_VOLUME_STORAGE_KEY);
    if (stored === null) return null;
    const volume = Number.parseFloat(stored);
    return Number.isFinite(volume) ? Math.min(Math.max(volume, 0), 1) : null;
  } catch {
    return null;
  }
}

export function saveVolumeSetting(volume: number): void {
  try {
    setSecureItem(AUDIO_VOLUME_STORAGE_KEY, String(volume));
  } catch {
    // Storage can be unavailable; the setting still applies this session.
  }
}
