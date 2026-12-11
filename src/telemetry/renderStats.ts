/**
 * Dev-only renderer counters shown in the telemetry overlay.
 *
 * `renderer.info.programs.length` is the number of compiled shader programs.
 * Watching it during play is how the maintainer confirms a light-count change
 * no longer compiles new variants mid-run (#217). Kept out of the full telemetry
 * store because it is sampled once a second, not per event.
 */

export interface RenderStatsSnapshot {
  programs: number;
}

let programs = 0;
const listeners = new Set<() => void>();
let cachedSnapshot: RenderStatsSnapshot | null = null;

export function setRenderProgramCount(count: number) {
  if (count === programs) return;
  programs = count;
  cachedSnapshot = null;
  for (const listener of listeners) listener();
}

export function getRenderStatsSnapshot(): RenderStatsSnapshot {
  cachedSnapshot ??= { programs };
  return cachedSnapshot;
}

export function subscribeRenderStats(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
