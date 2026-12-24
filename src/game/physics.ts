import type { GameMode } from './types';

/**
 * Pure deterministic 3D vector interface (structurally compatible with THREE.Vector3).
 * Zero DOM or Three.js imports so this module can run and be tested directly in Node.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const PHYSICS_CONSTANTS = {
  FIXED_DT: 1 / 120,
  MAX_FRAME_DT: 0.05,
  MAX_SUBSTEPS: 6,
  GRAVITY: 24,

  // Exponential linear + quadratic aerodynamic drag
  // Steady-state freefall: 0.026*v^2 + 0.32*v - 24 = 0 -> ~24.85 m/s terminal velocity
  FREE_LINEAR_DRAG: 0.32,
  FREE_QUAD_DRAG: 0.026,
  // Steady-state hooked: 0.036*v^2 + 0.45*v - 24 = 0 -> ~20.3 m/s (< freefall)
  HOOKED_LINEAR_DRAG: 0.45,
  HOOKED_QUAD_DRAG: 0.036,
  SWING_TANGENTIAL_DAMPING: 0.38,

  // Elastic 3D spring-damper rope
  ROPE_STIFFNESS: 185,
  ROPE_DAMPING: 14.5,
  ROPE_MAX_STRETCH: 1.4,
  ROPE_MIN_LENGTH: 2.8,
  ROPE_MAX_LENGTH: 17.5,

  // Anti-exploit, stun, health, and reach limits
  GRAPPLE_COOLDOWN: 0.22,
  STUN_LOCKOUT: 0.75,
  INVULN_DURATION: 1.2,
  MAX_GRAPPLE_REACH: 18,
  MAX_GRAPPLE_BELOW: 4.5,
  MAX_HP: 3,

  // Cliff geometry & collision
  BASE_HALF_WIDTH: 14.0,
  MIN_HALF_WIDTH: 11.5,
  CLIMBER_RADIUS: 0.85,
  CLIFF_RESTITUTION: 0.25,
  CLIFF_FRICTION: 0.82,
  OUTER_Z_OFFSET: 9.0,

  // Damage & death thresholds
  FALL_DAMAGE_SPEED: 18.0,
  BASE_LEDGE_FALL_DAMAGE_SPEED: 19.0,
  FALL_FATAL_SPEED: 26.0,
  FALL_DAMAGE_MIN_ALTITUDE: 10.0,

  // Bounds & out-of-bounds
  EDGE_WARN_MARGIN: 2.5,
  EDGE_WARN_ABS_X: 11.5,
  EDGE_FATAL_MARGIN: 1.5,
  EDGE_FATAL_ABS_X: 15.5,
  ABYSS_MIN_Y: -6.0,
  ABYSS_DROP_DISTANCE: 22.0,

  // 3D summit helipad victory footprint
  HELIPAD_HEIGHT_OFFSET: 1.0,
  HELIPAD_HALF_WIDTH: 10.5,
  HELIPAD_MIN_Z: -3.5,
  HELIPAD_MAX_Z: 6.5,
} as const;

/**
 * Returns the tapered half-width of the cliff ridge at world altitude y.
 * Stage climbs taper smoothly toward the summit; endless climbs gently undulate.
 */
export function getCliffHalfWidth(y: number, summitHeight: number, mode: GameMode): number {
  const base = PHYSICS_CONSTANTS.BASE_HALF_WIDTH;
  const minW = PHYSICS_CONSTANTS.MIN_HALF_WIDTH;
  if (mode === 'stage' && summitHeight > 0) {
    const t = Math.max(0, Math.min(1, y / summitHeight));
    const smoothT = t * t * (3 - 2 * t);
    return base + (minW - base) * smoothT;
  }
  const gentleWave = Math.sin(Math.max(0, y) * 0.018) * 0.8;
  return Math.max(minW, Math.min(base, 13.2 + gentleWave));
}

/**
 * Deterministic continuous cliff front-surface Z coordinate at world (x, y).
 * Curves cleanly backward at the ridge flanks with broad vertical buttresses,
 * alcoves, overhangs, and subtle strata. Zero chunk seams across all y.
 */
export function getCliffSurfaceZ(
  x: number,
  y: number,
  halfWidth: number = PHYSICS_CONSTANTS.BASE_HALF_WIDTH,
): number {
  const safeHalfW = Math.max(1, halfWidth);
  const ratio = Math.min(Math.abs(x) / safeHalfW, 1.35);
  const edgeCurve = -Math.pow(ratio, 2.2) * 3.8;
  const buttress =
    Math.sin(y * 0.085 + x * 0.14) * 1.35 +
    Math.cos(y * 0.19 - x * 0.22) * 0.65;
  const strata = Math.sin(y * 0.31 + Math.cos(x * 0.28) * 1.2) * 0.22;
  return edgeCurve + buttress + strata;
}

/**
 * Outward unit surface normal (+Z facing) of the cliff at world (x, y)
 * computed via central finite differences.
 */
export function getCliffNormal(
  x: number,
  y: number,
  halfWidth: number = PHYSICS_CONSTANTS.BASE_HALF_WIDTH,
): Vec3 {
  const eps = 0.25;
  const dzdx =
    (getCliffSurfaceZ(x + eps, y, halfWidth) - getCliffSurfaceZ(x - eps, y, halfWidth)) /
    (2 * eps);
  const dzdy =
    (getCliffSurfaceZ(x, y + eps, halfWidth) - getCliffSurfaceZ(x, y - eps, halfWidth)) /
    (2 * eps);

  // Outward normal for z = f(x, y) is (-df/dx, -df/dy, 1) normalized
  const nx = -dzdx;
  const ny = -dzdy;
  const nz = 1;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

/**
 * Applies exponentially stable linear + quadratic aerodynamic drag to vel (in place).
 * Returns the new scalar speed after drag.
 */
export function applyAerodynamicDrag(vel: Vec3, hooked: boolean, dt: number): number {
  const safeDt = Math.max(0, dt);
  const speed = Math.hypot(vel.x, vel.y, vel.z);
  if (speed === 0 || safeDt === 0) return speed;

  const linearDrag = hooked
    ? PHYSICS_CONSTANTS.HOOKED_LINEAR_DRAG
    : PHYSICS_CONSTANTS.FREE_LINEAR_DRAG;
  const quadDrag = hooked
    ? PHYSICS_CONSTANTS.HOOKED_QUAD_DRAG
    : PHYSICS_CONSTANTS.FREE_QUAD_DRAG;

  const factor = Math.exp(-(linearDrag + quadDrag * speed) * safeDt);
  vel.x *= factor;
  vel.y *= factor;
  vel.z *= factor;
  return speed * factor;
}

/**
 * Solves a 3D elastic spring-damper rope constraint between pos and anchor.
 * Mutates pos (soft positional clamp on extreme stretch) and vel (spring force + damping).
 */
export function solveRopeConstraint(
  pos: Vec3,
  vel: Vec3,
  anchor: Vec3,
  ropeLength: number,
  dt: number,
): { dist: number; stretch: number; tension: number; taut: boolean } {
  const dx = pos.x - anchor.x;
  const dy = pos.y - anchor.y;
  const dz = pos.z - anchor.z;
  const dist = Math.hypot(dx, dy, dz);

  if (dist <= ropeLength || dist < 1e-6) {
    return { dist, stretch: 0, tension: 0, taut: false };
  }

  const nx = dx / dist;
  const ny = dy / dist;
  const nz = dz / dist;
  const stretch = dist - ropeLength;
  const safeDt = Math.max(0, dt);

  const radialVel = vel.x * nx + vel.y * ny + vel.z * nz;

  // Angular swing damping applied cleanly to the tangential component
  const tx = vel.x - nx * radialVel;
  const ty = vel.y - ny * radialVel;
  const tz = vel.z - nz * radialVel;
  const tanDamp = Math.exp(-PHYSICS_CONSTANTS.SWING_TANGENTIAL_DAMPING * safeDt);

  // Hooke spring + radial velocity damping (pull-only rope)
  const springAccel = Math.max(
    0,
    PHYSICS_CONSTANTS.ROPE_STIFFNESS * stretch + PHYSICS_CONSTANTS.ROPE_DAMPING * radialVel,
  );
  let nextRadialVel = radialVel - springAccel * safeDt;

  // Soft positional clamp to prevent extreme stretch / tunneling during heavy impacts
  if (stretch > PHYSICS_CONSTANTS.ROPE_MAX_STRETCH) {
    const excess = stretch - PHYSICS_CONSTANTS.ROPE_MAX_STRETCH;
    pos.x -= nx * excess;
    pos.y -= ny * excess;
    pos.z -= nz * excess;
    if (nextRadialVel > 0) {
      nextRadialVel = 0;
    }
  }

  vel.x = tx * tanDamp + nx * nextRadialVel;
  vel.y = ty * tanDamp + ny * nextRadialVel;
  vel.z = tz * tanDamp + nz * nextRadialVel;

  const tension = Math.min(1, Math.max(0, stretch / PHYSICS_CONSTANTS.ROPE_MAX_STRETCH));
  return { dist, stretch, tension, taut: true };
}

/**
 * Resolves climber collision against the deterministic 3D cliff face.
 * Pushes climber outward along the cliff normal, reflects inward velocity with
 * low restitution, and applies tangential rock friction to slow wall scraping.
 */
export function resolveCliffCollision(
  pos: Vec3,
  vel: Vec3,
  radius: number,
  halfWidth: number,
): { hit: boolean; impactSpeed: number; normal: Vec3 } {
  const cliffZ = getCliffSurfaceZ(pos.x, pos.y, halfWidth);
  const minZ = cliffZ + radius;
  const normal = getCliffNormal(pos.x, pos.y, halfWidth);

  if (pos.z >= minZ) {
    return { hit: false, impactSpeed: 0, normal };
  }

  const penetration = minZ - pos.z;
  pos.x += normal.x * penetration;
  pos.y += normal.y * penetration;
  pos.z = minZ;

  const vn = vel.x * normal.x + vel.y * normal.y + vel.z * normal.z;
  if (vn >= 0) {
    return { hit: true, impactSpeed: 0, normal };
  }

  const impactSpeed = -vn;
  const tx = vel.x - normal.x * vn;
  const ty = vel.y - normal.y * vn;
  const tz = vel.z - normal.z * vn;

  const friction = PHYSICS_CONSTANTS.CLIFF_FRICTION;
  const restitution = PHYSICS_CONSTANTS.CLIFF_RESTITUTION;
  const outVel = impactSpeed * restitution;

  vel.x = tx * friction + normal.x * outVel;
  vel.y = ty * friction + normal.y * outVel;
  vel.z = tz * friction + normal.z * outVel;

  return { hit: true, impactSpeed, normal };
}

/**
 * Evaluates fall/impact damage against the cliff face or starting snow base ledge.
 */
export function evaluateFallDamage(
  impactSpeed: number,
  maxReachedY: number,
  isBaseLedge: boolean,
): { damage: number; fatal: boolean; reason: string | null; category: 'fall' | null } {
  if (isBaseLedge && maxReachedY <= PHYSICS_CONSTANTS.FALL_DAMAGE_MIN_ALTITUDE) {
    return { damage: 0, fatal: false, reason: null, category: null };
  }

  if (impactSpeed >= PHYSICS_CONSTANTS.FALL_FATAL_SPEED) {
    return {
      damage: PHYSICS_CONSTANTS.MAX_HP,
      fatal: true,
      reason: 'SMASHED ON THE ROCKS',
      category: 'fall',
    };
  }

  const threshold = isBaseLedge
    ? PHYSICS_CONSTANTS.BASE_LEDGE_FALL_DAMAGE_SPEED
    : PHYSICS_CONSTANTS.FALL_DAMAGE_SPEED;

  if (impactSpeed >= threshold) {
    return {
      damage: 1,
      fatal: false,
      reason: 'FATAL IMPACT',
      category: 'fall',
    };
  }

  return { damage: 0, fatal: false, reason: null, category: null };
}

/**
 * Checks ridge-edge drop-off warnings/death and abyss fall death.
 */
export function checkBoundsDeath(
  pos: Vec3,
  maxReachedY: number,
  halfWidth: number,
): {
  dangerEdge: boolean;
  boundsWarning: string | null;
  dead: boolean;
  reason: string | null;
  category: 'fall' | 'bounds' | null;
} {
  const warnX = Math.min(
    PHYSICS_CONSTANTS.EDGE_WARN_ABS_X,
    halfWidth - PHYSICS_CONSTANTS.EDGE_WARN_MARGIN,
  );
  const fatalX = Math.min(
    PHYSICS_CONSTANTS.EDGE_FATAL_ABS_X,
    halfWidth + PHYSICS_CONSTANTS.EDGE_FATAL_MARGIN,
  );
  const fallThreshold = Math.max(
    PHYSICS_CONSTANTS.ABYSS_MIN_Y,
    maxReachedY - PHYSICS_CONSTANTS.ABYSS_DROP_DISTANCE,
  );

  if (Math.abs(pos.x) > fatalX) {
    return {
      dangerEdge: true,
      boundsWarning: 'RIDGE DROP-OFF',
      dead: true,
      reason: 'FELL OFF THE RIDGE',
      category: 'bounds',
    };
  }

  if (pos.y < fallThreshold) {
    return {
      dangerEdge: false,
      boundsWarning: 'FALLING!',
      dead: true,
      reason: 'FELL INTO THE ABYSS',
      category: 'fall',
    };
  }

  if (Math.abs(pos.x) > warnX) {
    return {
      dangerEdge: true,
      boundsWarning: 'CLIFF EDGE',
      dead: false,
      reason: null,
      category: null,
    };
  }

  if (pos.y < fallThreshold + 6.0) {
    return {
      dangerEdge: false,
      boundsWarning: 'LOW ALTITUDE',
      dead: false,
      reason: null,
      category: null,
    };
  }

  return {
    dangerEdge: false,
    boundsWarning: null,
    dead: false,
    reason: null,
    category: null,
  };
}

/**
 * Checks whether the climber is inside the 3D summit helipad victory footprint.
 */
export function checkHelipadVictory(pos: Vec3, summitHeight: number): boolean {
  return (
    pos.y >= summitHeight + PHYSICS_CONSTANTS.HELIPAD_HEIGHT_OFFSET &&
    Math.abs(pos.x) <= PHYSICS_CONSTANTS.HELIPAD_HALF_WIDTH &&
    pos.z >= PHYSICS_CONSTANTS.HELIPAD_MIN_Z &&
    pos.z <= PHYSICS_CONSTANTS.HELIPAD_MAX_Z
  );
}
