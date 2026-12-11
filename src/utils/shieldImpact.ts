/**
 * Placement math for the shield ripple that marks a base hit.
 *
 * `useShieldImpacts` records the asteroid's world position when it hit the
 * platform. The ripple renders inside the platform's shield group, which is
 * offset from the hull origin, so the world point has to be converted into
 * that group's parent space before it can be used as a child position (#197).
 */

/** Radius of the platform hull cylinder, matching its collider and mesh. */
export const PLATFORM_RADIUS = 12;

/** Half-height of the platform hull cylinder. */
export const PLATFORM_HALF_HEIGHT = 1;

/** Offset of the shield group that parents the ripples, relative to the hull. */
export const SHIELD_GROUP_OFFSET: [number, number, number] = [0, 1.05, 0];

/** Lift off the hull so the expanding ring does not z-fight the surface. */
export const SHIELD_RIPPLE_SURFACE_OFFSET = 0.05;

export interface HullContact {
  /** Closest point on the hull surface, in world space. */
  point: [number, number, number];
  /** Outward unit normal of the hull at that point. */
  normal: [number, number, number];
}

/**
 * Projects a world-space impact position onto the platform hull.
 *
 * The asteroid's centre is at most one asteroid radius away from the hull when
 * Rapier reports the collision, so the closest point on the hull is where the
 * contact happened. The normal lets the ripple lie flat on the surface it
 * struck instead of always facing the platform centre.
 */
export function projectToHull(pos: [number, number, number]): HullContact {
  const [x, y, z] = pos;
  const radial = Math.hypot(x, z);
  const clampedY = Math.max(-PLATFORM_HALF_HEIGHT, Math.min(PLATFORM_HALF_HEIGHT, y));

  let px: number;
  let py: number;
  let pz: number;
  if (radial > PLATFORM_RADIUS) {
    // Outside the footprint: the nearest surface is the side wall.
    const scale = PLATFORM_RADIUS / radial;
    px = x * scale;
    py = clampedY;
    pz = z * scale;
  } else {
    // Inside the footprint: the nearest surface is one of the caps.
    px = x;
    py = y < 0 ? -PLATFORM_HALF_HEIGHT : PLATFORM_HALF_HEIGHT;
    pz = z;
  }

  let nx = x - px;
  let ny = y - py;
  let nz = z - pz;
  const length = Math.hypot(nx, ny, nz);
  if (length < 1e-6) {
    // Exactly on the surface (or at the centre): fall back to the nearest cap.
    nx = 0;
    ny = y < 0 ? -1 : 1;
    nz = 0;
  } else {
    nx /= length;
    ny /= length;
    nz /= length;
  }

  return { point: [px, py, pz], normal: [nx, ny, nz] };
}

/**
 * Converts a world-space point into the parent space of the shield ripples.
 * The ripples render inside the offset shield group, so this is the inverse of
 * that group's transform.
 */
export function worldToShieldRippleSpace(pos: [number, number, number]): [number, number, number] {
  return [
    pos[0] - SHIELD_GROUP_OFFSET[0],
    pos[1] - SHIELD_GROUP_OFFSET[1],
    pos[2] - SHIELD_GROUP_OFFSET[2],
  ];
}
