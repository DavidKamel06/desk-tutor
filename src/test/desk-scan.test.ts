/**
 * The Claude desktop tool's CPU pipeline: detect a Whitelines page in a full
 * 1080p frame and flatten it, on synthetic frames.
 */
import { createRequire } from "node:module";
import { beforeAll, describe, expect, it } from "vitest";
import { downscale, findPage, findPaperEdges, warpPage } from "@/lib/desk-scan";
import { projectRectangle } from "@/lib/homography";
import { renderScene } from "./helpers/synthetic-whitelines";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cv: any;
beforeAll(async () => {
  // require, not import(): the OpenCV module is a thenable, and awaiting it hangs.
  const mod = createRequire(import.meta.url)("@techstark/opencv-js");
  const box = await new Promise<{ cv: unknown }>((resolve) => {
    if (typeof mod.Mat === "function") resolve({ cv: mod });
    else mod.onRuntimeInitialized = () => resolve({ cv: mod });
  });
  cv = box.cv;
}, 30_000);

describe("downscale", () => {
  it("averages blocks and keeps the aspect ratio", () => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) data.set(i % 2 ? [200, 100, 0, 255] : [0, 100, 200, 255], i * 4);
    const s = downscale({ data, width: 4, height: 4 }, 2);
    expect([s.width, s.height]).toEqual([2, 2]);
    expect(Array.from(s.data.slice(0, 4))).toEqual([100, 100, 100, 255]);
  });

  it("leaves small images alone", () => {
    const img = { data: new Uint8ClampedArray(16), width: 2, height: 2 };
    expect(downscale(img, 1280)).toBe(img);
  });
});

describe("scan a 1080p camera frame", () => {
  it("finds the page held up and flattens it so the codes sit in the corners", () => {
    const page = projectRectangle(210, 297, {
      focal: 1440,
      principal: { x: 960, y: 540 },
      distance: 480,
      pitch: 6,
      yaw: 20,
      roll: -5,
      shift: { x: 0, y: 20 },
    });
    const { image, truth } = renderScene({
      width: 1920,
      height: 1080,
      page,
      blur: 1.4,
      noise: 1.5,
    });
    const corners = findPage(cv, image);
    expect(corners).not.toBeNull();
    corners!.forEach((p, i) => {
      expect(Math.abs(p.x * 1920 - truth[i]!.x)).toBeLessThan(6);
      expect(Math.abs(p.y * 1080 - truth[i]!.y)).toBeLessThan(6);
    });

    const flat = warpPage(image, corners!);
    // A4 portrait, 1600 px on the long side.
    expect(flat.height).toBe(1600);
    expect(flat.width).toBe(Math.round(1600 / Math.SQRT2));
    // Inside the flattened page it is paper (light), not desk (dark).
    const at = (x: number, y: number) =>
      flat.data[(Math.round(y * flat.height) * flat.width + Math.round(x * flat.width)) * 4]!;
    for (const [x, y] of [
      [0.1, 0.1],
      [0.9, 0.1],
      [0.9, 0.9],
      [0.1, 0.9],
      [0.5, 0.5],
    ] as const)
      expect(at(x, y)).toBeGreaterThan(110); // paper ~200 (less on ink), desk ~60
  }, 60_000);

  it("returns null for a frame without a page", () => {
    const page = projectRectangle(210, 297, {
      focal: 1440,
      principal: { x: 960, y: 540 },
      distance: 480,
    });
    const { image } = renderScene({ width: 1920, height: 1080, page, codes: false, noise: 1.5 });
    expect(findPage(cv, image)).toBeNull();
  }, 60_000);

  it("without codes, finds the sheet by its outline so only the paper is sent", () => {
    const page = projectRectangle(210, 297, {
      focal: 1440,
      principal: { x: 960, y: 540 },
      distance: 480,
      yaw: 15,
    });
    const { image } = renderScene({ width: 1920, height: 1080, page, codes: false, noise: 1.5 });
    const edges = findPaperEdges(cv, image);
    expect(edges).not.toBeNull();
    edges!.forEach((p, i) => {
      expect(Math.abs(p.x * 1920 - page[i]!.x)).toBeLessThan(15);
      expect(Math.abs(p.y * 1080 - page[i]!.y)).toBeLessThan(15);
    });
  }, 60_000);
});
