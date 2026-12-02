import { describe, expect, it } from "vitest";
import { createCornerSmoother, selectPageFromMarkers, type Marker } from "@/lib/whitelines";
import type { Corners } from "@/lib/desk-settings";

const marker = (cx: number, cy: number, s = 0.02): Marker => ({
  center: { x: cx, y: cy },
  pts: [
    { x: cx - s, y: cy - s },
    { x: cx + s, y: cy - s },
    { x: cx + s, y: cy + s },
    { x: cx - s, y: cy + s },
  ],
  area: 4 * s * s,
});

describe("Whitelines marker selection", () => {
  it("returns the outer corner of each code in TL TR BR BL order", () => {
    const c = selectPageFromMarkers([marker(0.8, 0.8), marker(0.2, 0.2), marker(0.8, 0.2), marker(0.2, 0.8)]);
    expect(c).toEqual([
      { x: 0.18, y: 0.18 },
      { x: 0.82, y: 0.18 },
      { x: 0.82, y: 0.82 },
      { x: 0.18, y: 0.82 },
    ].map((p) => ({ x: expect.closeTo(p.x, 6), y: expect.closeTo(p.y, 6) })));
  });
  it("picks the 4 codes spanning the largest quad and ignores small blobs inside", () => {
    const c = selectPageFromMarkers([
      marker(0.1, 0.1), marker(0.9, 0.12), marker(0.88, 0.9), marker(0.12, 0.88),
      marker(0.5, 0.5, 0.01), marker(0.4, 0.6, 0.01),
    ]);
    expect(c?.[0].x).toBeCloseTo(0.08);
    expect(c?.[2].y).toBeCloseTo(0.92);
  });
  it("handles a trapezoid from a steep tilt", () => {
    const c = selectPageFromMarkers([marker(0.35, 0.2, 0.01), marker(0.65, 0.2, 0.01), marker(0.95, 0.85), marker(0.05, 0.85)]);
    expect(c?.[0]).toEqual({ x: expect.closeTo(0.34), y: expect.closeTo(0.19) });
    expect(c?.[3]).toEqual({ x: expect.closeTo(0.03), y: expect.closeTo(0.87) });
  });
  it("needs 4 codes", () => expect(selectPageFromMarkers([marker(0.1, 0.1), marker(0.9, 0.1), marker(0.9, 0.9)])).toBeNull());
  it("drops the inner ring of the same code", () =>
    expect(selectPageFromMarkers([marker(0.1, 0.1), marker(0.1, 0.1, 0.01), marker(0.9, 0.1), marker(0.9, 0.9)])).toBeNull());
  it("rejects a tiny quad", () =>
    expect(selectPageFromMarkers([marker(0.5, 0.5, 0.001), marker(0.51, 0.5, 0.001), marker(0.51, 0.51, 0.001), marker(0.5, 0.51, 0.001)])).toBeNull());
});

const sq = (o: number): Corners => [
  { x: 0.1 + o, y: 0.1 }, { x: 0.9 + o, y: 0.1 }, { x: 0.9 + o, y: 0.9 }, { x: 0.1 + o, y: 0.9 },
];

describe("corner smoothing", () => {
  it("ignores jumps under 1%", () => {
    const s = createCornerSmoother();
    s.push(sq(0));
    expect(s.push(sq(0.005))).toEqual(sq(0));
  });
  it("averages the last 3 results", () => {
    const s = createCornerSmoother();
    s.push(sq(0));
    s.push(sq(0.02));
    expect(s.push(sq(0.04))[0].x).toBeCloseTo(0.12);
    expect(s.push(sq(0.06))[0].x).toBeCloseTo(0.14);
  });
  it("follows a big move at once", () => {
    const s = createCornerSmoother();
    s.push(sq(0));
    expect(s.push(sq(0.2))[0].x).toBeCloseTo(0.3);
  });
});
