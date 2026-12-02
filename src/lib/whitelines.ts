/**
 * Whitelines paper: pure rules for the four corner codes. No DOM and no
 * OpenCV here (that is in page-detect.ts); tested in src/test/whitelines.test.ts.
 *
 * All coordinates here are in one isotropic unit (pixels of the analysed
 * frame): distances and "outer corner" only make sense when x and y use the
 * same scale. Normalize to 0–1 afterwards.
 */
import type { Corners, Point } from "@/lib/desk-settings";
import { orderCorners } from "@/lib/homography";

/** One square corner-code candidate: its 4 outline points, centre and area (same units). */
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

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Drop candidates whose centre lies inside a bigger one (inner ring or core of the same code). */
export function dedupeMarkers(ms: readonly Marker[]): Marker[] {
  const sorted = [...ms].sort((a, b) => b.area - a.area);
  const out: Marker[] = [];
  for (const m of sorted) {
    const r = Math.sqrt(m.area);
    if (!out.some((o) => dist(o.center, m.center) < Math.max(r, Math.sqrt(o.area)) * 0.7))
      out.push(m);
  }
  return out;
}

/**
 * Drop squares that sit in a grid of similar squares (keyboard keys, a
 * checkerboard): a corner code has no look-alike close by. "Close" is
 * `reach` times the marker's side; "similar" is an area ratio within 1:3.
 */
export function dropClustered(
  ms: readonly Marker[],
  { reach = 3, maxNeighbours = 1 } = {},
): Marker[] {
  return ms.filter((m) => {
    const side = Math.sqrt(m.area);
    let n = 0;
    for (const o of ms) {
      if (o === m) continue;
      const ratio = o.area / m.area;
      if (ratio > 1 / 3 && ratio < 3 && dist(o.center, m.center) < reach * side) n++;
    }
    return n <= maxNeighbours;
  });
}

export type SelectOptions = {
  /** Area of the analysed frame in the markers' units; the page quad must cover minAreaShare of it. */
  frameArea?: number;
  minAreaShare?: number;
  /** How many candidates (the ones farthest out first) to try in combinations of 4. */
  maxCandidates?: number;
  /** Largest allowed area ratio between the biggest and smallest of the 4 codes (perspective makes far codes smaller). */
  maxAreaRatio?: number;
};

/**
 * Pick the 4 markers whose centres form the largest convex quadrilateral, and
 * return the OUTER corner of each (the outline point farthest from the page
 * centre), ordered TL, TR, BR, BL. null when there aren't 4 usable markers.
 */
export function selectPageFromMarkers(
  markers: readonly Marker[],
  { frameArea = 1, minAreaShare = 0.02, maxCandidates = 24, maxAreaRatio = 8 }: SelectOptions = {},
): Corners | null {
  let ms = dedupeMarkers(markers);
  if (ms.length < 4) return null;
  // The page's codes are its extreme points: try the candidates farthest from the middle first.
  const mx = ms.reduce((s, m) => s + m.center.x, 0) / ms.length;
  const my = ms.reduce((s, m) => s + m.center.y, 0) / ms.length;
  const far = (m: Marker) => Math.hypot(m.center.x - mx, m.center.y - my);
  ms = [...ms].sort((a, b) => far(b) - far(a)).slice(0, maxCandidates);

  let best: { area: number; four: Marker[] } | null = null;
  const n = ms.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++) {
          const four = [ms[a]!, ms[b]!, ms[c]!, ms[d]!];
          const areas = four.map((m) => m.area);
          if (Math.max(...areas) > maxAreaRatio * Math.min(...areas)) continue;
          const quad = orderCorners(four.map((m) => m.center));
          if (!isConvex(quad)) continue;
          const area = Math.abs(polygonArea(quad));
          if (!best || area > best.area) best = { area, four };
        }
  if (!best || best.area < minAreaShare * frameArea) return null;
  const centres = best.four.map((m) => m.center);
  const centre = {
    x: centres.reduce((s, p) => s + p.x, 0) / 4,
    y: centres.reduce((s, p) => s + p.y, 0) / 4,
  };
  const outer = best.four.map((m) =>
    m.pts.reduce((o, p) => (dist(p, centre) > dist(o, centre) ? p : o), m.pts[0] ?? m.center),
  );
  return orderCorners(outer);
}

/** Pixel corners -> normalized 0–1 corners of a w x h frame. */
export function normalizeTo(c: Corners, w: number, h: number): Corners {
  return c.map((p) => ({ x: p.x / w, y: p.y / h })) as Corners;
}

/** Largest corner movement between two detections (normalized units). */
export function maxCornerMove(a: Corners, b: Corners): number {
  return Math.max(...a.map((p, i) => dist(p, b[i]!)));
}

/**
 * True when two detections of the same page are close enough to call the page
 * held still: no corner moved more than `tol` (normalized; 0.015 = 1.5% of the
 * frame: ~29 px across and ~16 px up/down in a 1080p frame).
 */
export function isSteady(prev: Corners | null, next: Corners, tol = 0.015): boolean {
  if (!prev) return false;
  return maxCornerMove(prev, next) <= tol;
}

/**
 * Decides when to capture while the page is in view: as soon as two detections
 * in a row agree (page held still), or, if the page keeps moving (a hand holding
 * it up), after `maxWaits` detections in a row anyway, so it never waits forever.
 * A detection without the codes (miss) starts over.
 */
export function createCaptureGate({
  tol = 0.015,
  maxWaits = 4,
}: { tol?: number; maxWaits?: number } = {}) {
  let prev: Corners | null = null;
  let waits = 0;
  return {
    /** Feed a detection with all 4 codes; "capture" means: use this frame. */
    push(c: Corners): { decision: "capture" | "wait"; move: number | null } {
      const move = prev ? maxCornerMove(prev, c) : null;
      if (isSteady(prev, c, tol) || waits + 1 >= maxWaits) {
        prev = null;
        waits = 0;
        return { decision: "capture", move };
      }
      prev = c;
      waits++;
      return { decision: "wait", move };
    },
    miss() {
      prev = null;
      waits = 0;
    },
  };
}
