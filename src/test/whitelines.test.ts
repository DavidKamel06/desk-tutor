import { describe, expect, it } from "vitest";
import {
  dropClustered,
  createCaptureGate,
  isSteady,
  normalizeTo,
  polygonArea,
  selectPageFromMarkers,
  type Marker,
} from "@/lib/whitelines";
import type { Corners } from "@/lib/desk-settings";
import { applyHomography, computeHomography } from "@/lib/homography";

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
    const c = selectPageFromMarkers([
      marker(0.8, 0.8),
      marker(0.2, 0.2),
      marker(0.8, 0.2),
      marker(0.2, 0.8),
    ]);
    expect(c).toEqual(
      [
        { x: 0.18, y: 0.18 },
        { x: 0.82, y: 0.18 },
        { x: 0.82, y: 0.82 },
        { x: 0.18, y: 0.82 },
      ].map((p) => ({ x: expect.closeTo(p.x, 6), y: expect.closeTo(p.y, 6) })),
    );
  });
  it("picks the 4 codes spanning the largest quad and ignores small blobs inside", () => {
    const c = selectPageFromMarkers([
      marker(0.1, 0.1),
      marker(0.9, 0.12),
      marker(0.88, 0.9),
      marker(0.12, 0.88),
      marker(0.5, 0.5, 0.01),
      marker(0.4, 0.6, 0.01),
    ]);
    expect(c?.[0].x).toBeCloseTo(0.08);
    expect(c?.[2].y).toBeCloseTo(0.92);
  });
  it("needs 4 codes", () =>
    expect(
      selectPageFromMarkers([marker(0.1, 0.1), marker(0.9, 0.1), marker(0.9, 0.9)]),
    ).toBeNull());
  it("drops the inner ring of the same code", () =>
    expect(
      selectPageFromMarkers([
        marker(0.1, 0.1),
        marker(0.1, 0.1, 0.01),
        marker(0.9, 0.1),
        marker(0.9, 0.9),
      ]),
    ).toBeNull());
  it("rejects a tiny quad", () =>
    expect(
      selectPageFromMarkers([
        marker(0.5, 0.5, 0.001),
        marker(0.51, 0.5, 0.001),
        marker(0.51, 0.51, 0.001),
        marker(0.5, 0.51, 0.001),
      ]),
    ).toBeNull());
});

const sq = (o: number): Corners => [
  { x: 0.1 + o, y: 0.1 },
  { x: 0.9 + o, y: 0.1 },
  { x: 0.9 + o, y: 0.9 },
  { x: 0.1 + o, y: 0.9 },
];

describe("isSteady (page held still before capture)", () => {
  it("is false for the first detection", () => expect(isSteady(null, sq(0))).toBe(false));
  it("is true when no corner moved more than 0.8%", () =>
    expect(isSteady(sq(0), sq(0.005))).toBe(true));
  it("is false while the page is moving", () => expect(isSteady(sq(0), sq(0.03))).toBe(false));
  it("checks every corner, not the average", () => {
    const moved = sq(0);
    moved[2] = { x: 0.95, y: 0.9 };
    expect(isSteady(sq(0), moved)).toBe(false);
  });
});

describe("createCaptureGate (when to take the still)", () => {
  it("captures on the second detection when the page is held still", () => {
    const g = createCaptureGate();
    expect(g.push(sq(0)).decision).toBe("wait");
    expect(g.push(sq(0.005)).decision).toBe("capture");
  });

  it("captures anyway after maxWaits detections of a moving page (never waits forever)", () => {
    const g = createCaptureGate({ maxWaits: 4 });
    const moves = [0, 0.05, 0.1, 0.15].map((o) => g.push(sq(o)).decision);
    expect(moves).toEqual(["wait", "wait", "wait", "capture"]);
  });

  it("starts over when the codes are lost", () => {
    const g = createCaptureGate({ maxWaits: 3 });
    g.push(sq(0));
    g.push(sq(0.05));
    g.miss();
    expect(g.push(sq(0.1)).decision).toBe("wait");
  });

  it("reports how far the page moved", () => {
    const g = createCaptureGate();
    g.push(sq(0));
    expect(g.push(sq(0.03)).move).toBeCloseTo(0.03);
  });
});

/** A square code of side s (pixels) centred at (cx, cy). */
const px = (cx: number, cy: number, s = 16): Marker => ({
  center: { x: cx, y: cy },
  pts: [
    { x: cx - s / 2, y: cy - s / 2 },
    { x: cx + s / 2, y: cy - s / 2 },
    { x: cx + s / 2, y: cy + s / 2 },
    { x: cx - s / 2, y: cy + s / 2 },
  ],
  area: s * s,
});

/**
 * The 4 corner codes of a page whose code OUTER corners land on `page` (pixels),
 * projected with real perspective: each code is a square of `side` (share of the
 * page width) in its page corner.
 */
function projectedCodes(page: Corners, side = 0.04): Marker[] {
  const h = computeHomography(
    [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
    page,
  );
  const sx = side;
  const sy = side / Math.SQRT2; // A4: the same square is a smaller share of the height
  return [
    [0, 0],
    [1 - sx, 0],
    [1 - sx, 1 - sy],
    [0, 1 - sy],
  ].map(([x0, y0]) => {
    const pts = [
      { x: x0!, y: y0! },
      { x: x0! + sx, y: y0! },
      { x: x0! + sx, y: y0! + sy },
      { x: x0!, y: y0! + sy },
    ].map((p) => applyHomography(h, p));
    const center = {
      x: pts.reduce((a, p) => a + p.x, 0) / 4,
      y: pts.reduce((a, p) => a + p.y, 0) / 4,
    };
    return { center, pts, area: Math.abs(polygonArea(pts)) };
  });
}

describe("marker selection in pixel units", () => {
  const FRAME = 1280 * 720;

  it("picks each code's outer corner in a wide 16:9 frame", () => {
    const c = selectPageFromMarkers([px(400, 100), px(880, 100), px(880, 620), px(400, 620)], {
      frameArea: FRAME,
    });
    expect(c).toEqual([
      { x: 392, y: 92 },
      { x: 888, y: 92 },
      { x: 888, y: 628 },
      { x: 392, y: 628 },
    ]);
  });

  it("finds the codes among many ink blobs inside the page", () => {
    const ink = Array.from({ length: 40 }, (_, i) =>
      px(450 + (i % 8) * 50, 150 + Math.floor(i / 8) * 80, 10),
    );
    const c = selectPageFromMarkers(
      [...ink, px(400, 100), px(880, 100), px(880, 620), px(400, 620)],
      {
        frameArea: FRAME,
      },
    );
    expect(c?.[0]).toEqual({ x: 392, y: 92 });
    expect(c?.[2]).toEqual({ x: 888, y: 628 });
  });

  it("accepts far codes much smaller than near ones when maxAreaRatio allows it (steep tilt)", () => {
    // Real perspective: the far (top) codes come out ~15x smaller in area.
    const page: Corners = [
      { x: 520, y: 110 },
      { x: 770, y: 110 },
      { x: 980, y: 610 },
      { x: 300, y: 610 },
    ];
    const four = projectedCodes(page);
    expect(selectPageFromMarkers(four, { frameArea: FRAME, maxAreaRatio: 8 })).toBeNull();
    const c = selectPageFromMarkers(four, { frameArea: FRAME, maxAreaRatio: 40 });
    c!.forEach((p, i) => {
      expect(p.x).toBeCloseTo(page[i]!.x, 6);
      expect(p.y).toBeCloseTo(page[i]!.y, 6);
    });
  });

  it("rejects 4 dark blobs that can't be one page's codes (eyes, hair, shadows)", () => {
    // Same quad as a real page, but blob sizes that no perspective produces:
    // big at one far corner, tiny at the near ones.
    const blobs = [px(520, 110, 30), px(770, 110, 8), px(980, 610, 10), px(300, 610, 24)];
    expect(selectPageFromMarkers(blobs, { frameArea: FRAME, maxAreaRatio: 40 })).toBeNull();
  });

  it("rejects blobs that sit inside the page instead of in its corners", () => {
    // Four equal squares, but each far bigger than a code relative to their quad.
    const big = [px(500, 200, 90), px(780, 200, 90), px(780, 480, 90), px(500, 480, 90)];
    expect(selectPageFromMarkers(big, { frameArea: FRAME })).toBeNull();
  });

  it("skips a huge blob far outside the page when its size doesn't match the codes", () => {
    const c = selectPageFromMarkers(
      [px(400, 100), px(880, 100), px(880, 620), px(400, 620), px(1200, 40, 90)],
      {
        frameArea: FRAME,
      },
    );
    expect(c?.[1]).toEqual({ x: 888, y: 92 });
  });

  it("orders the corners TL, TR, BR, BL for a page rotated by ~30°", () => {
    const rot = (x: number, y: number) => {
      const a = Math.PI / 6;
      const dx = x - 640;
      const dy = y - 360;
      return {
        x: 640 + dx * Math.cos(a) - dy * Math.sin(a),
        y: 360 + dx * Math.sin(a) + dy * Math.cos(a),
      };
    };
    const centres = [rot(440, 80), rot(840, 80), rot(840, 640), rot(440, 640)]; // A4-shaped
    const c = selectPageFromMarkers(
      // The codes turn with the page.
      [centres[2]!, centres[0]!, centres[3]!, centres[1]!].map((p) => {
        const m = px(p.x, p.y);
        const pts = m.pts.map((q) => {
          const a = Math.PI / 6;
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          return {
            x: p.x + dx * Math.cos(a) - dy * Math.sin(a),
            y: p.y + dx * Math.sin(a) + dy * Math.cos(a),
          };
        });
        return { ...m, pts };
      }),
      { frameArea: FRAME },
    );
    // Clockwise on screen, starting nearest the top-left.
    const area = polygonArea(c!);
    expect(area).toBeGreaterThan(0);
    expect(c![0].x + c![0].y).toBe(Math.min(...c!.map((p) => p.x + p.y)));
  });
});

describe("dropClustered", () => {
  it("removes a grid of look-alike squares (keyboard keys) but keeps isolated codes", () => {
    const keys = Array.from({ length: 20 }, (_, i) =>
      px(60 + (i % 10) * 58, 640 + Math.floor(i / 10) * 34, 30),
    );
    const codes = [px(400, 100), px(880, 100), px(880, 560), px(400, 560)];
    const kept = dropClustered([...keys, ...codes]);
    expect(kept).toHaveLength(4);
    expect(kept).toEqual(expect.arrayContaining(codes));
  });

  it("keeps a code with a much smaller blob next to it (its own inner core)", () => {
    const code = px(400, 100, 20);
    expect(dropClustered([code, px(400, 100, 6), px(880, 100, 20)])).toContain(code);
  });
});

describe("normalizeTo", () => {
  it("divides x by the width and y by the height", () => {
    const c = normalizeTo(
      [
        { x: 128, y: 72 },
        { x: 1152, y: 72 },
        { x: 1152, y: 648 },
        { x: 128, y: 648 },
      ],
      1280,
      720,
    );
    expect(c[0]).toEqual({ x: 0.1, y: 0.1 });
    expect(c[2]).toEqual({ x: 0.9, y: 0.9 });
  });
});
