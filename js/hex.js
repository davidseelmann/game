/**
 * Pure axial hex grid math (pointy-top orientation).
 * Coordinates use axial (q, r) with implicit s = -q - r.
 */

export const DIRECTIONS = Object.freeze([
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
]);

export const SQRT3 = Math.sqrt(3);

export function keyFor(q, r) {
  return `${q},${r}`;
}

export function parseKey(key) {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
}

/**
 * Generates all hexes in a regular hexagon of the given radius.
 * R=3 -> 37, R=4 -> 61, R=5 -> 91 hexes.
 */
export function generateBoard(radius) {
  const cells = [];
  for (let q = -radius; q <= radius; q++) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r++) {
      cells.push({ q, r, key: keyFor(q, r) });
    }
  }
  return cells;
}

/**
 * Returns on-board neighbor keys for coordinate (q, r).
 */
export function getNeighbors(q, r, validKeySet) {
  const result = [];
  for (const [dq, dr] of DIRECTIONS) {
    const key = keyFor(q + dq, r + dr);
    if (!validKeySet || validKeySet.has(key)) {
      result.push(key);
    }
  }
  return result;
}

/**
 * Axial distance between two hex coordinates { q, r }.
 */
export function hexDistance(a, b) {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = (-a.q - a.r) - (-b.q - b.r);
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));
}

/**
 * Pointy-top axial to 2D pixel projection.
 */
export function hexToPixel(q, r, size) {
  const x = size * (SQRT3 * q + (SQRT3 / 2) * r);
  const y = size * ((3 / 2) * r);
  return { x, y };
}

/**
 * Returns SVG polygon points string for a pointy-top hex centered at (cx, cy).
 */
export function hexPolygonPoints(cx, cy, size) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    const x = cx + size * Math.cos(angle);
    const y = cy + size * Math.sin(angle);
    pts.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(' ');
}
