/**
 * Whitelines corner-code detection on synthetic camera frames, with the same
 * OpenCV version the browser loads (4.10). See helpers/synthetic-whitelines.ts.
 */
import { createRequire } from "node:module";
import { beforeAll, describe, expect, it } from "vitest";
import type { Corners } from "@/lib/desk-settings";
import { projectRectangle } from "@/lib/homography";
import { findPageEdgesInImage, findWhitelinesInImage } from "@/lib/page-detect";
import { renderScene, type SceneOptions } from "./helpers/synthetic-whitelines";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;
let cv: CV;

beforeAll(async () => {
  // require, not import(): the OpenCV module is a thenable, and awaiting it hangs.
  const mod = createRequire(import.meta.url)("@techstark/opencv-js");
  const box = await new Promise<{ cv: CV }>((resolve) => {
    if (typeof mod.Mat === "function") resolve({ cv: mod });
    else mod.onRuntimeInitialized = () => resolve({ cv: mod });
  });
  cv = box.cv;
}, 30_000);

/** Largest corner error in pixels of the frame. */
function maxErrorPx(found: Corners | null, truth: Corners, w: number, h: number): number {
  if (!found) return Infinity;
  return Math.max(...found.map((p, i) => Math.hypot(p.x * w - truth[i]!.x, p.y * h - truth[i]!.y)));
}

const W = 1280;
const H = 720;

/**
 * An A4 page as the MacBook camera (≈ 0.75 x frame width focal length) really
 * sees it: a pinhole projection, so the detector's "is this an A4 page?" check
 * applies. pitch < 0 tilts the top of the page away (a desk seen from the lid).
 */
const view = (v: Partial<Parameters<typeof projectRectangle>[2]>): Corners =>
  projectRectangle(210, 297, {
    focal: 960,
    principal: { x: W / 2, y: H / 2 },
    distance: 450,
    ...v,
  });

/**
 * Real Whitelines paper: the codes are rounded outlines only ~5–10 grey levels
 * LIGHTER than the paper (measured on a MacBook Air camera frame, where a code
 * held up at arm's length is ~24 px wide in 1280 px). The camera's own
 * processing leaves little noise. Allowed corner error: px in 1280 x 720 (the
 * rounded code corners cost ~3 px).
 */
const SCENES: { name: string; scene: SceneOptions; tolerance?: number }[] = [
  {
    name: "held up in front of the camera, turned (like the real test frame)",
    scene: {
      page: view({ distance: 480, pitch: 6, yaw: 20, roll: -5, shift: { x: 0, y: 20 } }),
      blur: 1,
      noise: 1.5,
    },
  },
  {
    name: "lying on the desk, seen from above",
    scene: { page: view({ distance: 480, pitch: -10, roll: 3 }), blur: 1, noise: 1.5 },
  },
  {
    name: "lying on the desk, seen from a tilted lid",
    tolerance: 5,
    scene: {
      page: view({ distance: 440, pitch: -35, shift: { x: 0, y: -10 } }),
      blur: 1,
      noise: 1.5,
    },
  },
  {
    name: "faint codes (+5 levels), dimmer on one side",
    scene: {
      page: view({ distance: 500, pitch: 5, yaw: -15, roll: 4, shift: { x: 0, y: 15 } }),
      blur: 1.2,
      noise: 1.5,
      light: [0.85, 1.05],
      codeContrast: 5,
      seed: 4,
    },
  },
  {
    name: "keyboard in view at the bottom of the frame",
    tolerance: 5,
    scene: {
      page: view({ distance: 470, pitch: -30, shift: { x: 0, y: -40 } }),
      blur: 1,
      noise: 1.5,
      keyboard: true,
      seed: 3,
    },
  },
];

describe("Whitelines corner codes on synthetic camera frames", () => {
  for (const { name, scene, tolerance = 4 } of SCENES) {
    it(`finds all 4 codes within ${tolerance} px: ${name}`, () => {
      const { image, truth } = renderScene({ width: W, height: H, ...scene });
      const r = findWhitelinesInImage(cv, image);
      expect(r.via).toBe("markers");
      expect(maxErrorPx(r.corners, truth, W, H)).toBeLessThan(tolerance);
    });
  }

  it("never returns wrong corners: each result is accurate or null (blur, contrast, light, noise sweep)", () => {
    const page = SCENES[0]!.scene.page;
    let found = 0;
    let runs = 0;
    for (const blur of [0.8, 1.3, 2])
      for (const codeContrast of [4, 8])
        for (const light of [
          [0.8, 1.05],
          [1, 1],
        ] as [number, number][]) {
          const { image, truth } = renderScene({
            width: W,
            height: H,
            page,
            blur,
            codeContrast,
            light,
            noise: 2,
            seed: runs,
          });
          const r = findWhitelinesInImage(cv, image);
          runs++;
          if (r.corners) {
            found++;
            expect(maxErrorPx(r.corners, truth, W, H)).toBeLessThan(5);
          }
        }
    // Very faint and blurred codes vanish; there "not found" is the right answer.
    expect(found / runs).toBeGreaterThanOrEqual(0.5);
  }, 120_000);

  it("still finds the codes with a face, hair and clutter around the page", () => {
    for (const seed of [51, 52, 53]) {
      const { image, truth } = renderScene({
        width: W,
        height: H,
        ...SCENES[0]!.scene,
        distractors: 40,
        seed,
      });
      expect(maxErrorPx(findWhitelinesInImage(cv, image).corners, truth, W, H)).toBeLessThan(4);
    }
  }, 60_000);

  it("returns null for a frame full of dark spots and the paper without codes", () => {
    for (const seed of [31, 32, 33, 34]) {
      const { image } = renderScene({
        width: W,
        height: H,
        ...SCENES[0]!.scene,
        codes: false,
        distractors: 60,
        seed,
      });
      expect(findWhitelinesInImage(cv, image).corners).toBeNull();
    }
  }, 60_000);

  it("returns null, not something else, when the codes are too small to see", () => {
    const { image, truth } = renderScene({
      width: W,
      height: H,
      page: view({ distance: 1300, pitch: -40 }),
      blur: 1.3,
      noise: 2,
    });
    const r = findWhitelinesInImage(cv, image);
    if (r.corners) expect(maxErrorPx(r.corners, truth, W, H)).toBeLessThan(5);
  });

  it("works on a 1080p frame too (the camera before downscaling)", () => {
    const page = SCENES[0]!.scene.page.map((p) => ({ x: p.x * 1.5, y: p.y * 1.5 })) as Corners;
    const { image, truth } = renderScene({
      width: 1920,
      height: 1080,
      page,
      blur: 1.5,
      noise: 1.5,
    });
    const r = findWhitelinesInImage(cv, image);
    expect(maxErrorPx(r.corners, truth, 1920, 1080)).toBeLessThan(6);
  });

  it("the edge fallback finds lined paper without codes", () => {
    const { image } = renderScene({ width: W, height: H, ...SCENES[1]!.scene, codes: false });
    expect(findWhitelinesInImage(cv, image).corners).toBeNull();
    const edges = findPageEdgesInImage(cv, image);
    expect(maxErrorPx(edges, SCENES[1]!.scene.page, W, H)).toBeLessThan(8);
  });
});
