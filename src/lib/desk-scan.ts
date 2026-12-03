/**
 * Desk scan on the CPU, for the Claude desktop tool (claude-plugin/): find a
 * Whitelines page in a camera frame and flatten it to an A4 image. Same
 * detection as the web app; the warp is done here instead of in WebGL.
 * Pure functions on RGBA pixel buffers; tested in src/test/desk-scan.test.ts.
 */
import type { Corners } from "@/lib/desk-settings";
import { applyHomography, outputToSource, warpedSize } from "@/lib/homography";
import { findPageEdgesInImage, findWhitelinesInImage, type ImageLike } from "@/lib/page-detect";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;

/** Long side the detector works at (as in the browser). */
export const DETECT_LONG_SIDE = 1280;

/** Scale an RGBA image so its long side is at most `maxLong` (box average: no aliasing). */
export function downscale(img: ImageLike, maxLong: number): ImageLike {
  const s = maxLong / Math.max(img.width, img.height);
  if (s >= 1) return img;
  const w = Math.max(1, Math.round(img.width * s));
  const h = Math.max(1, Math.round(img.height * s));
  const out = new Uint8ClampedArray(w * h * 4);
  const fx = img.width / w;
  const fy = img.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * fy);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * fx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * img.width + xx) * 4;
          r += img.data[i]!;
          g += img.data[i + 1]!;
          b += img.data[i + 2]!;
          n++;
        }
      const o = (y * w + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Flatten the page: every output pixel looks up its camera position through
 * the homography (bilinear sample). `corners` are normalized 0–1, TL TR BR BL.
 */
export function warpPage(img: ImageLike, corners: Corners, maxLong = 1600): ImageLike {
  const { width: w, height: h } = warpedSize(img.width, img.height, { maxLong });
  const hm = outputToSource(corners, false);
  const out = new Uint8ClampedArray(w * h * 4);
  const W = img.width;
  const H = img.height;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = applyHomography(hm, { x: (x + 0.5) / w, y: (y + 0.5) / h });
      const sx = Math.min(W - 1, Math.max(0, p.x * W - 0.5));
      const sy = Math.min(H - 1, Math.max(0, p.y * H - 0.5));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(W - 1, x0 + 1);
      const y1 = Math.min(H - 1, y0 + 1);
      const ax = sx - x0;
      const ay = sy - y0;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const a = img.data[(y0 * W + x0) * 4 + c]!;
        const b = img.data[(y0 * W + x1) * 4 + c]!;
        const d = img.data[(y1 * W + x0) * 4 + c]!;
        const e = img.data[(y1 * W + x1) * 4 + c]!;
        out[o + c] = (a * (1 - ax) + b * ax) * (1 - ay) + (d * (1 - ax) + e * ax) * ay;
      }
      out[o + 3] = 255;
    }
  return { data: out, width: w, height: h };
}

/** Find the Whitelines page in a full-size frame; corners normalized 0–1, or null. */
export function findPage(cv: CV, frame: ImageLike): Corners | null {
  return findWhitelinesInImage(cv, downscale(frame, DETECT_LONG_SIDE)).corners;
}

/**
 * Any sheet of paper, by its outline (no corner codes needed): corners
 * normalized 0–1, or null. Used so the tool can send just the paper, never
 * the whole camera frame with the student's face in it.
 */
export function findPaperEdges(cv: CV, frame: ImageLike): Corners | null {
  return findPageEdgesInImage(cv, downscale(frame, 640));
}
