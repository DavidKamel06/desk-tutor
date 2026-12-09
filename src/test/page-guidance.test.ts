import { describe, expect, it } from "vitest";
import type { Corners } from "@/lib/desk-settings";
import { guidePage } from "@/lib/page-guidance";

/** Axis-aligned page with centre (cx, cy) and size (w, h), normalized. */
const page = (cx: number, cy: number, w: number, h: number): Corners => [
  { x: cx - w / 2, y: cy - h / 2 },
  { x: cx + w / 2, y: cy - h / 2 },
  { x: cx + w / 2, y: cy + h / 2 },
  { x: cx - w / 2, y: cy + h / 2 },
];

describe("guidePage", () => {
  it("asks for the notebook when nothing is found", () => {
    expect(guidePage({ corners: null })).toEqual({
      level: "none",
      text: "Hold the notebook up to the camera",
    });
  });

  it("says closer / further back from the page size", () => {
    expect(guidePage({ corners: page(0.5, 0.5, 0.3, 0.4) }).text).toBe("Closer");
    expect(guidePage({ corners: page(0.5, 0.5, 0.95, 0.95) }).text).toBe("Further back");
  });

  it("says further back when the page runs off the frame", () => {
    expect(guidePage({ corners: page(0.5, 0.5, 0.7, 1.0) }).text).toBe("Further back");
  });

  it("moves a low page higher and a high page lower", () => {
    expect(guidePage({ corners: page(0.5, 0.8, 0.5, 0.35) }).text).toBe("Higher");
    expect(guidePage({ corners: page(0.5, 0.2, 0.5, 0.35) }).text).toBe("Lower");
  });

  it("mirrors left and right like a selfie preview", () => {
    // Left in the raw frame is the student's right: tell them to go left.
    expect(guidePage({ corners: page(0.25, 0.5, 0.35, 0.5) }).text).toBe("To the left");
    expect(guidePage({ corners: page(0.75, 0.5, 0.35, 0.5) }).text).toBe("To the right");
    expect(guidePage({ corners: page(0.25, 0.8, 0.4, 0.5) }).text).toBe("Higher, to the left");
  });

  it("tells the student to keep still once the page is well placed", () => {
    const corners = page(0.5, 0.5, 0.5, 0.6);
    expect(guidePage({ corners, move: 0.05 })).toEqual({ level: "hold", text: "Keep still" });
    expect(guidePage({ corners, move: 0.001 }).level).toBe("hold");
  });

  it("asks for all four corner marks when only the outline was found", () => {
    const g = guidePage({ corners: page(0.5, 0.5, 0.5, 0.6), viaCodes: false });
    expect(g.level).toBe("adjust");
    expect(g.text).toMatch(/corner marks/);
  });
});
