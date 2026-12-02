/**
 * Whitelines paper: pure rules for the four corner codes. No DOM and no
 * OpenCV here (that is in page-detect.ts); tested in src/test/whitelines.test.ts.
 */
import type { Corners, Point } from "@/lib/desk-settings";
import { orderCorners } from "@/lib/homography";

/** One square corner-code candidate: its 4 outline points and centre (any consistent units). */
export type Marker = { center: Point; pts: Point[]; area: number };

/** Signed polygon area (shoelace). */
export function polygonArea(p: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

function isConvex(q: Corners): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const c = q[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-12) return false;
    const s = Math.sign(cross);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** Drop candidates whose centre lies inside a bigger one (inner ring of the same code). */
export function dedupeMarkers(ms: readonly Marker[]): Marker[] {
  const sorted = [...ms].sort((a, b) => b.area - a.area);
  const out: Marker[] = [];
  for (const m of sorted) {
    const r = Math.sqrt(m.area);
    if (!out.some((o) => Math.hypot(o.center.x - m.center.x, o.center.y - m.center.y) < Math.max(r, Math.sqrt(o.area)) * 0.7))
      out.push(m);
  }
  return out;
}

/**
 * Pick the 4 markers whose centres form the largest convex quadrilateral, and
 * return the OUTER corner of each (the point farthest from the page centre),
 * ordered TL, TR, BR, BL. null when fewer than 4 usable markers.
 * minAreaShare: the quad must cover at least this share of `frameArea`.
 */
export function selectPageFromMarkers(
  markers: readonly Marker[],
  { frameArea = 1, minAreaShare = 0.02, maxCandidates = 12 }: { frameArea?: number; minAreaShare?: number; maxCandidates?: number } = {},
): Corners | null {
  const ms = dedupeMarkers(markers).slice(0, maxCandidates);
  if (ms.length < 4) return null;
  let best: { area: number; four: Marker[] } | null = null;
  const n = ms.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++) {
          const four = [ms[a]!, ms[b]!, ms[c]!, ms[d]!];
          const quad = orderCorners(four.map((m) => m.center));
          if (!isConvex(quad)) continue;
          const area = Math.abs(polygonArea(quad));
          if (!best || area > best.area) best = { area, four };
        }
  if (!best || best.area < minAreaShare * frameArea) return null;
  const centres = best.four.map((m) => m.center);
  const cx = centres.reduce((s, p) => s + p.x, 0) / 4;
  const cy = centres.reduce((s, p) => s + p.y, 0) / 4;
  const outer = best.four.map((m) =>
    m.pts.reduce((far, p) => (Math.hypot(p.x - cx, p.y - cy) > Math.hypot(far.x - cx, far.y - cy) ? p : far), m.pts[0] ?? m.center),
  );
  return orderCorners(outer);
}

/**
 * Smooths live detections: ignores moves under `minJump` (normalized, 1% =
 * 0.01) and averages the last `window` accepted results.
 */
export function createCornerSmoother({ minJump = 0.01, window = 3 }: { minJump?: number; window?: number } = {}) {
  let history: Corners[] = [];
  let current: Corners | null = null;
  const maxMove = (a: Corners, b: Corners) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i]!.x, p.y - b[i]!.y)));
  return {
    /** Feed a new detection; returns the corners to use, or the unchanged ones. */
    push(c: Corners): Corners {
      if (current && maxMove(current, c) < minJump) return current;
      // A large jump (page moved) restarts the average so it doesn't lag behind.
      if (current && maxMove(current, c) > 0.08) history = [];
      history = [...history, c].slice(-window);
      current = [0, 1, 2, 3].map((i) => ({
        x: history.reduce((s, h) => s + h[i]!.x, 0) / history.length,
        y: history.reduce((s, h) => s + h[i]!.y, 0) / history.length,
      })) as Corners;
      return current;
    },
    current: () => current,
    reset() {
      history = [];
      current = null;
    },
  };
}
