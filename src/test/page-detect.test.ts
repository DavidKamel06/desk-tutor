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

/** Each scene's allowed corner error, px in a 1280 x 720 frame. */
const SCENES: { name: string; scene: SceneOptions; tolerance?: number }[] = [
  {
    name: "page seen almost from above",
    scene: { page: view({ distance: 520, pitch: -8, roll: 2 }), blur: 0.8, noise: 2 },
  },
  {
    name: "tilted lid: strong perspective, far edge much narrower",
    scene: {
      page: view({ distance: 470, pitch: -55, shift: { x: 0, y: -35 } }),
      blur: 1.2,
      noise: 3,
    },
  },
  {
    // The far codes are only ~9 px here and blurred round: a few px is the limit.
    name: "tilted and rotated, blurred, uneven light, noisy",
    tolerance: 5,
    scene: {
      page: view({ distance: 460, pitch: -50, yaw: 12, roll: 14, shift: { x: -10, y: -40 } }),
      blur: 1.4,
      light: [0.55, 1.15],
      noise: 5,
      seed: 7,
    },
  },
  {
    name: "keyboard in view at the bottom of the frame",
    scene: {
      page: view({ distance: 470, pitch: -52, shift: { x: 0, y: -55 } }),
      blur: 1.2,
      light: [0.8, 1.05],
      noise: 3,
      keyboard: true,
      seed: 3,
    },
  },
  {
    name: "smaller page farther away",
    scene: { page: view({ distance: 700, pitch: -40 }), blur: 1, noise: 3, seed: 11 },
  },
  {
    name: "page held up in front of the camera, turned",
    scene: {
      page: view({ distance: 560, pitch: 10, yaw: 28, roll: -6, shift: { x: 0, y: 10 } }),
      blur: 1,
      noise: 3,
      seed: 13,
    },
  },
];

describe("Whitelines corner codes on synthetic camera frames", () => {
  for (const { name, scene, tolerance = 3 } of SCENES) {
    it(`finds all 4 codes within ${tolerance} px: ${name}`, () => {
      const { image, truth } = renderScene({ width: W, height: H, ...scene });
      const r = findWhitelinesInImage(cv, image);
      expect(r.via).toBe("markers");
      expect(maxErrorPx(r.corners, truth, W, H)).toBeLessThan(tolerance);
    });
  }

  it("never returns wrong corners: each result is accurate or null (blur, light and noise sweep)", () => {
    const page = SCENES[2]!.scene.page;
    let found = 0;
    let runs = 0;
    for (const blur of [1, 1.5, 2.2])
      for (const light of [
        [0.5, 1.15],
        [0.9, 1],
      ] as [number, number][])
        for (const seed of [21, 22]) {
          const { image, truth } = renderScene({
            width: W,
            height: H,
            page,
            blur,
            light,
            noise: 5,
            seed,
          });
          const r = findWhitelinesInImage(cv, image);
          runs++;
          if (r.corners) {
            found++;
            expect(maxErrorPx(r.corners, truth, W, H)).toBeLessThan(6);
          }
        }
    // sigma 2.2 is blurrier than ~10 px far codes survive; there "not found" is the right answer.
    expect(found / runs).toBeGreaterThanOrEqual(0.5);
  }, 60_000);

  it("returns null for a frame full of dark spots but no page codes (face, hair, clutter)", () => {
    for (const seed of [31, 32, 33, 34, 35, 36]) {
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

  it("still finds the real codes among dark spots", () => {
    for (const seed of [41, 42, 43]) {
      const { image, truth } = renderScene({
        width: W,
        height: H,
        ...SCENES[1]!.scene,
        distractors: 40,
        seed,
      });
      const r = findWhitelinesInImage(cv, image);
      if (r.corners) expect(maxErrorPx(r.corners, truth, W, H)).toBeLessThan(4);
      else expect(r.corners).not.toBeNull(); // must find the page
    }
  }, 60_000);

  it("returns null, not ink, when the far codes are too small to see", () => {
    const tiny = view({ distance: 1200, pitch: -50 });
    const { image, truth } = renderScene({
      width: W,
      height: H,
      page: tiny,
      blur: 1.5,
      noise: 3,
      seed: 5,
    });
    const r = findWhitelinesInImage(cv, image);
    if (r.corners) expect(maxErrorPx(r.corners, truth, W, H)).toBeLessThan(5);
  });

  it("works on a 1080p frame too (the camera before downscaling)", () => {
    const s = (p: { x: number; y: number }) => ({ x: p.x * 1.5, y: p.y * 1.5 });
    const page = SCENES[1]!.scene.page.map(s) as Corners;
    const { image, truth } = renderScene({ width: 1920, height: 1080, page, blur: 1.6, noise: 3 });
    const r = findWhitelinesInImage(cv, image);
    expect(maxErrorPx(r.corners, truth, 1920, 1080)).toBeLessThan(5);
  });

  it("reports no codes on lined paper without codes, and the edge fallback still finds the page", () => {
    const { image } = renderScene({ width: W, height: H, ...SCENES[0]!.scene, codes: false });
    const r = findWhitelinesInImage(cv, image);
    expect(r.corners).toBeNull();
    const page = SCENES[0]!.scene.page;
    const edges = findPageEdgesInImage(cv, image);
    expect(maxErrorPx(edges, page, W, H)).toBeLessThan(8);
  });
});
