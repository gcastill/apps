export const BOARD_W = 360;
export const BOARD_H = 490;

// Stadium / racetrack rotating conveyor loop positioned at the top of the depot.
// Bottom straightaway sits right above the truck loading bay chutes.
export const LOOP_LEFT = 22;
export const LOOP_RIGHT = 338;
export const LOOP_TOP = 26;
export const LOOP_BOTTOM = 110;
export const LOOP_RADIUS = (LOOP_BOTTOM - LOOP_TOP) / 2; // 42
export const LOOP_CX_LEFT = LOOP_LEFT + LOOP_RADIUS; // 64
export const LOOP_CX_RIGHT = LOOP_RIGHT - LOOP_RADIUS; // 296
export const LOOP_CY = (LOOP_TOP + LOOP_BOTTOM) / 2; // 68
export const LOOP_STRAIGHT_LEN = LOOP_CX_RIGHT - LOOP_CX_LEFT; // 232
export const LOOP_ARC_LEN = Math.PI * LOOP_RADIUS; // ~131.95
export const LOOP_PERIMETER = 2 * LOOP_STRAIGHT_LEN + 2 * LOOP_ARC_LEN;

export const PIPE_OUTER_STROKE = 30;
export const PIPE_INNER_STROKE = 22;

export const TUBE_TOP_Y = 164;
export const TUBE_HEIGHT = 214;
export const TUBE_BOTTOM_Y = TUBE_TOP_Y + TUBE_HEIGHT; // 378

export interface LoopSample {
  x: number;
  y: number;
  tx: number; // unit tangent x
  ty: number; // unit tangent y
  nx: number; // outward normal x
  ny: number; // outward normal y
  angleDeg: number;
}

/**
 * Parameterizes the stadium loop for s in [0, 1):
 * - Segment 0: Bottom straightaway, left -> right (x: LOOP_CX_LEFT -> LOOP_CX_RIGHT, y = LOOP_BOTTOM)
 * - Segment 1: Right semicircle, bottom -> top (CCW on screen: angle +pi/2 -> -pi/2)
 * - Segment 2: Top straightaway, right -> left (x: LOOP_CX_RIGHT -> LOOP_CX_LEFT, y = LOOP_TOP)
 * - Segment 3: Left semicircle, top -> bottom (angle -pi/2 -> -3pi/2)
 */
export function sampleLoop(sInput: number): LoopSample {
  const s = ((sInput % 1) + 1) % 1;
  let dist = s * LOOP_PERIMETER;

  // Segment 0: bottom straight (left -> right)
  if (dist < LOOP_STRAIGHT_LEN) {
    const x = LOOP_CX_LEFT + dist;
    return { x, y: LOOP_BOTTOM, tx: 1, ty: 0, nx: 0, ny: 1, angleDeg: 0 };
  }
  dist -= LOOP_STRAIGHT_LEN;

  // Segment 1: right semicircle (bottom -> top)
  if (dist < LOOP_ARC_LEN) {
    const theta = Math.PI / 2 - (dist / LOOP_ARC_LEN) * Math.PI;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const x = LOOP_CX_RIGHT + LOOP_RADIUS * cos;
    const y = LOOP_CY + LOOP_RADIUS * sin;
    // derivative w.r.t increasing dist (decreasing theta): (+sin, -cos)
    const tx = sin;
    const ty = -cos;
    return {
      x,
      y,
      tx,
      ty,
      nx: cos,
      ny: sin,
      angleDeg: (Math.atan2(ty, tx) * 180) / Math.PI,
    };
  }
  dist -= LOOP_ARC_LEN;

  // Segment 2: top straight (right -> left)
  if (dist < LOOP_STRAIGHT_LEN) {
    const x = LOOP_CX_RIGHT - dist;
    return { x, y: LOOP_TOP, tx: -1, ty: 0, nx: 0, ny: -1, angleDeg: 180 };
  }
  dist -= LOOP_STRAIGHT_LEN;

  // Segment 3: left semicircle (top -> bottom)
  const theta = -Math.PI / 2 - (dist / LOOP_ARC_LEN) * Math.PI;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const x = LOOP_CX_LEFT + LOOP_RADIUS * cos;
  const y = LOOP_CY + LOOP_RADIUS * sin;
  const tx = sin;
  const ty = -cos;
  return {
    x,
    y,
    tx,
    ty,
    nx: cos,
    ny: sin,
    angleDeg: (Math.atan2(ty, tx) * 180) / Math.PI,
  };
}

/**
 * SVG path `d` for the closed stadium loop centerline.
 */
export function getLoopSvgPath(): string {
  return [
    `M ${LOOP_CX_LEFT} ${LOOP_BOTTOM}`,
    `L ${LOOP_CX_RIGHT} ${LOOP_BOTTOM}`,
    `A ${LOOP_RADIUS} ${LOOP_RADIUS} 0 0 0 ${LOOP_CX_RIGHT} ${LOOP_TOP}`,
    `L ${LOOP_CX_LEFT} ${LOOP_TOP}`,
    `A ${LOOP_RADIUS} ${LOOP_RADIUS} 0 0 0 ${LOOP_CX_LEFT} ${LOOP_BOTTOM}`,
    'Z',
  ].join(' ');
}

export interface TubeLayout {
  tubeWidth: number;
  gap: number;
  ports: Array<{ x: number; y: number; s: number }>;
}

/**
 * Computes evenly spaced tube X coordinates and their exact attachment point (x, y, s)
 * along the bottom of the rotating loop pipe.
 */
export function computeTubeLayout(tubeCount: number): TubeLayout {
  const usableW = BOARD_W - 24;
  const gap = tubeCount >= 8 ? 6 : tubeCount >= 6 ? 8 : 12;
  const maxTubeW = 54;
  const tubeWidth = Math.min(
    maxTubeW,
    Math.floor((usableW - gap * (tubeCount - 1)) / tubeCount)
  );
  const totalW = tubeCount * tubeWidth + (tubeCount - 1) * gap;
  const startX = (BOARD_W - totalW) / 2;

  const ports: Array<{ x: number; y: number; s: number }> = [];
  for (let i = 0; i < tubeCount; i++) {
    const cx = startX + i * (tubeWidth + gap) + tubeWidth / 2;
    const { y, s } = projectXToBottomLoop(cx);
    ports.push({ x: cx, y, s });
  }

  return { tubeWidth, gap, ports };
}

function projectXToBottomLoop(x: number): { y: number; s: number } {
  if (x >= LOOP_CX_LEFT && x <= LOOP_CX_RIGHT) {
    const dist = x - LOOP_CX_LEFT;
    return { y: LOOP_BOTTOM, s: dist / LOOP_PERIMETER };
  }
  if (x < LOOP_CX_LEFT) {
    // Bottom-left arc: x = LOOP_CX_LEFT + R * cos(theta), theta in [pi/2, pi] -> equivalent to [-3pi/2, -pi]
    const clampedCos = Math.max(-1, Math.min(0, (x - LOOP_CX_LEFT) / LOOP_RADIUS));
    const phi = Math.acos(clampedCos); // in [pi/2, pi]
    const y = LOOP_CY + LOOP_RADIUS * Math.sin(phi);
    // In segment 3, theta goes from -pi/2 (top) to -3pi/2 (bottom)
    // Bottom-left has theta = -2pi + phi, so distance from -pi/2 is (-pi/2 - (-2pi + phi)) = 3pi/2 - phi
    const arcDist = (1.5 * Math.PI - phi) * LOOP_RADIUS;
    const dist = LOOP_STRAIGHT_LEN + LOOP_ARC_LEN + LOOP_STRAIGHT_LEN + arcDist;
    return { y, s: dist / LOOP_PERIMETER };
  }
  // Bottom-right arc: x > LOOP_CX_RIGHT
  const clampedCos = Math.max(0, Math.min(1, (x - LOOP_CX_RIGHT) / LOOP_RADIUS));
  const theta = Math.acos(clampedCos); // in [0, pi/2]
  const y = LOOP_CY + LOOP_RADIUS * Math.sin(theta);
  const arcDist = (Math.PI / 2 - theta) * LOOP_RADIUS;
  const dist = LOOP_STRAIGHT_LEN + arcDist;
  return { y, s: dist / LOOP_PERIMETER };
}
