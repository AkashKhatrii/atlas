/** Atmosphere sits outside the earth mesh, so clearance uses this radius. */
export const LANDING_GLOBE_RADIUS = 1.08;
export const LANDING_FOV = 40;
export const LANDING_SIDE_BY_SIDE = 900;

export interface LandingSafeArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LandingGlobeFrame {
  x: number;
  y: number;
  scale: number;
  /** Screen-space left edge of the globe, including atmosphere. */
  left: number;
  top: number;
  radiusPx: number;
}

const GAP = 28;
const MIN_SCALE = 0.52;

/** Space kept between the globe and the window edge. */
export function landingEdgePad(width: number): number {
  return Math.max(44, Math.round(width * 0.035));
}

function halfWorldHeight(cameraZ: number): number {
  return cameraZ * Math.tan((LANDING_FOV * Math.PI) / 360);
}

/** Screen radius of a sphere, using its silhouette rather than the center plane. */
function silhouetteRadiusPx(worldRadius: number, cameraZ: number, height: number): number {
  const angular = Math.asin(Math.min(0.98, worldRadius / Math.max(cameraZ, worldRadius + 0.2)));
  return (Math.tan(angular) / Math.tan((LANDING_FOV * Math.PI) / 360)) * (height / 2);
}

function screenToWorldX(screenX: number, width: number, height: number, cameraZ: number): number {
  const halfW = halfWorldHeight(cameraZ) * (width / height);
  return ((screenX - width / 2) / (width / 2)) * halfW;
}

function screenToWorldY(screenY: number, height: number, cameraZ: number): number {
  const halfH = halfWorldHeight(cameraZ);
  return -((screenY - height / 2) / (height / 2)) * halfH;
}

/** Places the landing globe so its limb stays clear of the hero copy. */
export function landingGlobeFrame(
  width: number,
  height: number,
  cameraZ: number,
  safe: LandingSafeArea,
): LandingGlobeFrame {
  const stacked = width < LANDING_SIDE_BY_SIDE;
  const edge = landingEdgePad(width);
  const fullRadius = silhouetteRadiusPx(LANDING_GLOBE_RADIUS, cameraZ, height);

  if (stacked) {
    const top = Math.max(safe.bottom + GAP, height * 0.5);
    const room = Math.max(140, height - top - edge);
    const scale = Math.min(1, Math.max(MIN_SCALE, room / (fullRadius * 1.2)));
    const radiusPx = fullRadius * scale;
    const centerY = top + radiusPx;
    return {
      x: 0,
      y: screenToWorldY(centerY, height, cameraZ),
      scale,
      left: width / 2 - radiusPx,
      top,
      radiusPx,
    };
  }

  const safeRight = Math.max(safe.right, width * 0.34);
  const freeLeft = safeRight + GAP;
  const freeRight = width - edge;
  const available = Math.max(160, freeRight - freeLeft);
  const scale = Math.min(1, Math.max(MIN_SCALE, available / 2 / fullRadius));
  const radiusPx = fullRadius * scale;
  const centerX = (freeLeft + freeRight) / 2;
  const centerY = height / 2 + 8;

  return {
    x: screenToWorldX(centerX, width, height, cameraZ),
    y: screenToWorldY(centerY, height, cameraZ),
    scale,
    left: centerX - radiusPx,
    top: centerY - radiusPx,
    radiusPx,
  };
}

export function labelHitsSafeArea(
  sx: number,
  sy: number,
  labelWidth: number,
  labelHeight: number,
  safe: LandingSafeArea,
  pad = 10,
): boolean {
  const left = sx - labelWidth / 2;
  const right = sx + labelWidth / 2;
  const top = sy - labelHeight / 2;
  const bottom = sy + labelHeight / 2;
  return right > safe.left - pad && left < safe.right + pad && bottom > safe.top - pad && top < safe.bottom + pad;
}
