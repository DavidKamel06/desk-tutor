/**
 * Perspective math for the DIY Desk View. Pure functions, no DOM: tested in
 * src/test/homography.test.ts.
 *
 * A homography is a 3x3 matrix H (row-major, h[8] = 1) that maps a point
 * (x, y) to ((h0 x + h1 y + h2) / w, (h3 x + h4 y + h5) / w) with
 * w = h6 x + h7 y + 1.
 */
import type { Corners, Point } from "@/lib/desk-settings";

export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** A4 paper: long side / short side. */
export const A4_RATIO = Math.SQRT2;

/** Output-space corners in the order TL, TR, BR, BL (unit square). */
const UNIT_SQUARE: Corners = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** Same square, flipped vertically: a 45° clip-on mirror turns the page upside down. */
const UNIT_SQUARE_MIRRORED: Corners = [
  { x: 0, y: 1 },
  { x: 1, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: 0 },
];

/** Solve A x = b (A is n x n) with Gaussian elimination and partial pivoting. Throws if A is singular. */
function solve(a: readonly (readonly number[])[], b: readonly number[]): number[] {
  const n = b.length;
  // Augmented matrix, stored flat: row r, column c is m[r * w + c].
  const w = n + 1;
  const m = new Float64Array(n * w);
  a.forEach((row, r) => {
    row.forEach((v, c) => (m[r * w + c] = v));
    m[r * w + n] = b[r] ?? 0;
  });
  const at = (r: number, c: number) => m[r * w + c] ?? 0;

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(at(r, col)) > Math.abs(at(pivot, col))) pivot = r;
    if (Math.abs(at(pivot, col)) < 1e-12)
      throw new Error("Degenerate corners: three of them lie on one line");
    if (pivot !== col) {
      for (let c = 0; c < w; c++) {
        const t = at(col, c);
        m[col * w + c] = at(pivot, c);
        m[pivot * w + c] = t;
      }
    }
    for (let r = col + 1; r < n; r++) {
      const f = at(r, col) / at(col, col);
      for (let c = col; c < w; c++) m[r * w + c] = at(r, c) - f * at(col, c);
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = at(r, n);
    for (let c = r + 1; c < n; c++) s -= at(r, c) * (x[c] ?? 0);
    x[r] = s / at(r, r);
  }
  return x;
}

/** Throws if any three of the 4 points (nearly) lie on one line: no homography can use them. */
function assertQuad(pts: readonly [Point, Point, Point, Point]) {
  for (let i = 0; i < 4; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % 4]!;
    const c = pts[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(cross) < 1e-9)
      throw new Error("Degenerate corners: three of them lie on one line");
  }
}

/** The homography that maps each src[i] onto dst[i] (solves the 8x8 system). */
export function computeHomography(src: Corners, dst: Corners): Mat3 {
  assertQuad(src);
  assertQuad(dst);
  const a: number[][] = [];
  const b: number[] = [];
  src.forEach(({ x, y }, i) => {
    const { x: u, y: v } = dst[i]!;
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  });
  const [h0, h1, h2, h3, h4, h5, h6, h7] = solve(a, b) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return [h0, h1, h2, h3, h4, h5, h6, h7, 1];
}

export function applyHomography(h: Mat3, p: Point): Point {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

/** Row-major 3x3 -> column-major, the layout gl.uniformMatrix3fv expects. */
export function toColumnMajor(h: Mat3): Float32Array {
  return new Float32Array([h[0], h[3], h[6], h[1], h[4], h[7], h[2], h[5], h[8]]);
}

/**
 * The matrix the shader needs: output pixel (normalized 0–1) -> raw camera
 * position (normalized 0–1). Mapping backwards means every output pixel gets
 * exactly one sample, with no holes.
 */
export function outputToSource(corners: Corners, mirror: boolean): Mat3 {
  return computeHomography(mirror ? UNIT_SQUARE_MIRRORED : UNIT_SQUARE, corners);
}

/**
 * Size of the flattened page in pixels: A4 proportions (portrait unless
 * landscape is asked for), long side = camera resolution, capped at maxLong.
 * The orientation is not guessed from the corners: with a tilted lid the page
 * is so foreshortened that a portrait sheet looks wider than tall.
 */
export function warpedSize(
  srcW: number,
  srcH: number,
  { maxLong = 1600, landscape = false }: { maxLong?: number; landscape?: boolean } = {},
): { width: number; height: number } {
  const long = Math.round(Math.min(maxLong, Math.max(srcW, srcH)));
  const short = Math.round(long / A4_RATIO);
  return landscape ? { width: long, height: short } : { width: short, height: long };
}

/**
 * Put 4 arbitrary points in the order TL, TR, BR, BL (as the calibration
 * handles expect), by angle around their centre. Works for any convex
 * quadrilateral, including strongly rotated ones.
 */
export function orderCorners(points: readonly Point[]): Corners {
  if (points.length !== 4) throw new Error("Expected 4 points");
  const cx = points.reduce((s, p) => s + p.x, 0) / 4;
  const cy = points.reduce((s, p) => s + p.y, 0) / 4;
  // y grows downwards, so increasing atan2 goes clockwise on screen: TL -> TR -> BR -> BL.
  const sorted: Point[] = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  // Start from the point closest to the top-left (smallest x + y).
  const sum = (p: Point) => p.x + p.y;
  let start = 0;
  sorted.forEach((p, i) => {
    if (sum(p) < sum(sorted[start]!)) start = i;
  });
  return [0, 1, 2, 3].map((k) => sorted[(start + k) % 4]!) as Corners;
}

/**
 * Width/height of the real-world rectangle seen as quad `c` (TL, TR, BR, BL,
 * pixels), for a pinhole camera with its optical centre at `principal`
 * (Zhang & He, "Whiteboard scanning and image enhancement", 2007). The focal
 * length is estimated from the quad's perspective when that is reliable, else
 * `focalGuess` (pixels) is used (weak perspective hardly depends on it).
 * null when no rectangle can look like this quad.
 */
export function rectangleAspect(
  c: Corners,
  principal: Point,
  focalGuess: number,
): { aspect: number; focal: number; estimated: boolean } | null {
  // Centre on the optical axis and scale by the focal guess: numbers near 1.
  const s = focalGuess;
  const m = (p: Point): [number, number, number] => [
    (p.x - principal.x) / s,
    (p.y - principal.y) / s,
    1,
  ];
  const cross = (a: number[], b: number[]) => [
    a[1]! * b[2]! - a[2]! * b[1]!,
    a[2]! * b[0]! - a[0]! * b[2]!,
    a[0]! * b[1]! - a[1]! * b[0]!,
  ];
  const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const m1 = m(c[0]); // TL
  const m2 = m(c[1]); // TR
  const m3 = m(c[3]); // BL
  const m4 = m(c[2]); // BR
  const m14 = cross(m1, m4);
  const d2 = dot(cross(m2, m4), m3);
  const d3 = dot(cross(m3, m4), m2);
  if (Math.abs(d2) < 1e-12 || Math.abs(d3) < 1e-12) return null;
  const k2 = dot(m14, m3) / d2;
  const k3 = dot(m14, m2) / d3;
  if (!(k2 > 0 && k3 > 0)) return null; // not a convex view of a plane in front of the camera
  const n2 = m2.map((v, i) => k2 * v - m1[i]!);
  const n3 = m3.map((v, i) => k3 * v - m1[i]!);
  // Focal length (in units of the guess) from the two vanishing directions.
  let f2 = 1;
  let estimated = false;
  const den = n2[2]! * n3[2]!;
  if (Math.abs(den) > 1e-4) {
    const est = -(n2[0]! * n3[0]! + n2[1]! * n3[1]!) / den;
    if (est > 0.25 && est < 4) {
      f2 = est; // trust it only when plausible (0.5x–2x the guess)
      estimated = true;
    }
  }
  // n^T B n with B ~ (K^-T K^-1) = diag(1, 1, f^2) in these centred, scaled units.
  const q = (n: number[]) => n[0]! * n[0]! + n[1]! * n[1]! + f2 * n[2]! * n[2]!;
  const aspect = Math.sqrt(q(n2) / q(n3));
  return Number.isFinite(aspect) && aspect > 0
    ? { aspect, focal: Math.sqrt(f2) * s, estimated }
    : null;
}

/**
 * Where the 4 corners of a w x h (mm) rectangle land in a camera image:
 * a pinhole camera with focal `focal` (px) and optical centre `principal`,
 * looking at the rectangle's centre from `distance` mm, rotated by `pitch`
 * (tilt away), `yaw` and `roll` (degrees), shifted by `shift` (mm, camera axes).
 * Used to build realistic test views.
 */
export function projectRectangle(
  w: number,
  h: number,
  {
    focal,
    principal,
    distance,
    pitch = 0,
    yaw = 0,
    roll = 0,
    shift = { x: 0, y: 0 },
  }: {
    focal: number;
    principal: Point;
    distance: number;
    pitch?: number;
    yaw?: number;
    roll?: number;
    shift?: Point;
  },
): Corners {
  const rad = Math.PI / 180;
  const [cp, sp] = [Math.cos(pitch * rad), Math.sin(pitch * rad)];
  const [cy, sy] = [Math.cos(yaw * rad), Math.sin(yaw * rad)];
  const [cr, sr] = [Math.cos(roll * rad), Math.sin(roll * rad)];
  const project = (x: number, y: number): Point => {
    // roll (in the page plane), then pitch (about x), then yaw (about y)
    let X = x * cr - y * sr;
    let Y = x * sr + y * cr;
    let Z = 0;
    [Y, Z] = [Y * cp - Z * sp, Y * sp + Z * cp];
    [X, Z] = [X * cy + Z * sy, -X * sy + Z * cy];
    X += shift.x;
    Y += shift.y;
    Z += distance;
    return { x: principal.x + (focal * X) / Z, y: principal.y + (focal * Y) / Z };
  };
  return [
    project(-w / 2, -h / 2),
    project(w / 2, -h / 2),
    project(w / 2, h / 2),
    project(-w / 2, h / 2),
  ];
}
