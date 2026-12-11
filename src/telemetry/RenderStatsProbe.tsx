import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { setRenderProgramCount } from "./renderStats";

const SAMPLE_INTERVAL_SECONDS = 1;

/**
 * Samples the renderer's compiled-program count once a second for the dev
 * telemetry overlay. Mounted inside the Canvas, dev builds only (#217).
 */
export default function RenderStatsProbe() {
  const gl = useThree((state) => state.gl);
  const elapsedRef = useRef(0);

  useFrame((_, delta) => {
    elapsedRef.current += delta;
    if (elapsedRef.current < SAMPLE_INTERVAL_SECONDS) return;
    elapsedRef.current = 0;
    setRenderProgramCount(gl.info.programs?.length ?? 0);
  });

  return null;
}
