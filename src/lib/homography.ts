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
