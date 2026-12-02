import { describe, expect, it } from "vitest";
import type { Corners, Point } from "@/lib/desk-settings";
import {
  A4_RATIO,
  IDENTITY,
  applyHomography,
  computeHomography,
  orderCorners,
  outputToSource,
  toColumnMajor,
  warpedSize,
} from "@/lib/homography";

const UNIT: Corners = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** A page seen from a tilted lid: the far edge (top) is narrower than the near edge. */
const TILTED: Corners = [
  { x: 0.3, y: 0.2 },
  { x: 0.7, y: 0.22 },
  { x: 0.95, y: 0.9 },
  { x: 0.05, y: 0.85 },
];

function expectClose(p: Point, q: Point) {
  expect(p.x).toBeCloseTo(q.x, 9);
  expect(p.y).toBeCloseTo(q.y, 9);
}

describe("computeHomography", () => {
  it("maps each source corner exactly onto its destination", () => {
    const h = computeHomography(UNIT, TILTED);
    UNIT.forEach((p, i) => expectClose(applyHomography(h, p), TILTED[i]!));
  });

  it("is the identity for identical point sets", () => {
    const h = computeHomography(TILTED, TILTED);
    h.forEach((v, i) => expect(v).toBeCloseTo(IDENTITY[i]!, 9));
  });

  it("keeps straight lines straight (the middle of an edge stays on that edge)", () => {
    const h = computeHomography(UNIT, TILTED);
    const mid = applyHomography(h, { x: 0.5, y: 0 });
    const [a, b] = [TILTED[0], TILTED[1]];
    const cross = (b.x - a.x) * (mid.y - a.y) - (b.y - a.y) * (mid.x - a.x);
    expect(cross).toBeCloseTo(0, 9);
  });

  it("round-trips: forward then backward gives the original point", () => {
    const fwd = computeHomography(UNIT, TILTED);
    const back = computeHomography(TILTED, UNIT);
    for (const p of [
      { x: 0.25, y: 0.75 },
      { x: 0.5, y: 0.5 },
      { x: 0.9, y: 0.1 },
    ]) {
      expectClose(applyHomography(back, applyHomography(fwd, p)), p);
    }
  });

  it("throws when three corners lie on one line", () => {
    const degenerate: Corners = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    expect(() => computeHomography(UNIT, degenerate)).toThrow(/Degenerate/);
  });
});

describe("outputToSource", () => {
  it("sends the output's corners to the calibrated corners (TL to TL, and so on)", () => {
    const h = outputToSource(TILTED, false);
    UNIT.forEach((p, i) => expectClose(applyHomography(h, p), TILTED[i]!));
  });

  it("flips vertically in mirror mode: the output's top-left samples the raw bottom-left", () => {
    const h = outputToSource(TILTED, true);
    expectClose(applyHomography(h, { x: 0, y: 0 }), TILTED[3]);
    expectClose(applyHomography(h, { x: 1, y: 0 }), TILTED[2]);
    expectClose(applyHomography(h, { x: 1, y: 1 }), TILTED[1]);
    expectClose(applyHomography(h, { x: 0, y: 1 }), TILTED[0]);
  });
});

describe("toColumnMajor", () => {
  it("transposes for WebGL", () => {
    expect(Array.from(toColumnMajor([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toEqual([
      1, 4, 7, 2, 5, 8, 3, 6, 9,
    ]);
  });
});

describe("warpedSize", () => {
  it("is A4 portrait by default, long side capped at maxLong", () => {
    const { width, height } = warpedSize(1920, 1080, { maxLong: 1600 });
    expect(height).toBe(1600);
    expect(height / width).toBeCloseTo(A4_RATIO, 2);
  });

  it("is A4 landscape when asked", () => {
    const { width, height } = warpedSize(1920, 1080, { maxLong: 1600, landscape: true });
    expect(width).toBe(1600);
    expect(width / height).toBeCloseTo(A4_RATIO, 2);
  });

  it("never upscales beyond the camera resolution", () => {
    expect(warpedSize(1280, 720).height).toBe(1280);
  });
});

describe("orderCorners", () => {
  it("orders shuffled points as TL, TR, BR, BL", () => {
    const shuffled = [TILTED[2], TILTED[0], TILTED[3], TILTED[1]];
    expect(orderCorners(shuffled)).toEqual(TILTED);
  });

  it("handles a page rotated by about 45°", () => {
    const diamond = [
      { x: 0.5, y: 0.1 },
      { x: 0.9, y: 0.5 },
      { x: 0.5, y: 0.9 },
      { x: 0.1, y: 0.5 },
    ];
    const ordered = orderCorners([diamond[2]!, diamond[0]!, diamond[3]!, diamond[1]!]);
    // Clockwise starting from the corner nearest the top-left.
    const h = computeHomography(UNIT, ordered);
    UNIT.forEach((p, i) => expectClose(applyHomography(h, p), ordered[i]!));
    const area = ordered.reduce((s, p, i) => {
      const q = ordered[(i + 1) % 4]!;
      return s + p.x * q.y - q.x * p.y;
    }, 0);
    expect(area).toBeGreaterThan(0); // positive = clockwise on screen (y down)
  });
});
