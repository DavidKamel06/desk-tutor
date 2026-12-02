import { describe, expect, it } from "vitest";
import { normalizeCorners, normalizeCornersByMode } from "@/lib/desk-settings";

const ok = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

describe("stored corners", () => {
  it("keeps 4 valid points", () => expect(normalizeCorners(ok)).toEqual(ok));
  it("rejects wrong shapes", () => {
    expect(normalizeCorners(ok.slice(0, 3))).toBeNull();
    expect(normalizeCorners({ x: 1 })).toBeNull();
    expect(normalizeCorners([...ok.slice(0, 3), { x: "a", y: 1 }])).toBeNull();
  });
  it("clamps to 0–1", () => expect(normalizeCorners([{ x: -1, y: 2 }, ...ok.slice(1)])?.[0]).toEqual({ x: 0, y: 1 }));
  it("drops bad modes only", () => expect(normalizeCornersByMode({ tilted: ok, mirror: "x" })).toEqual({ tilted: ok }));
});
