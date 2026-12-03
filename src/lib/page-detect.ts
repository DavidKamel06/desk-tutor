/**
 * Page detection with OpenCV.js: "Auto-detect page" and Whitelines live tracking.
 * OpenCV.js is ~10 MB, so it is only downloaded on first use (the button, or
 * Whitelines tracking once a camera runs), never on page load.
 *
 * The detectors themselves (findWhitelinesInImage, findPageEdgesInImage) take
 * plain RGBA image data and an OpenCV instance, so the tests run exactly the
 * same code in Node (src/test/page-detect.test.ts).
 */
import type { Corners, Point } from "@/lib/desk-settings";
import { orderCorners } from "@/lib/homography";
import {
  dedupeMarkers,
  dropClustered,
  normalizeTo,
  selectPageFromMarkers,
  type Marker,
} from "@/lib/whitelines";

const OPENCV_URL = "https://docs.opencv.org/4.10.0/opencv.js";
/** Page edges: work on a downscaled frame; faster, and small text no longer produces edges. */
const EDGES_LONG_SIDE = 640;
/** Ignore quadrilaterals smaller than this share of the frame. */
const MIN_AREA_SHARE = 0.1;
/** Whitelines corner codes are small at a steep angle: detect on a larger frame. */
const WHITELINES_LONG_SIDE = 1280;

// OpenCV.js ships no TypeScript types; keep the untyped surface in this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;

const LOAD_TIMEOUT_MS = 45_000;
/** Wrapped in a box: the OpenCV Module is a thenable, and resolving a Promise with it loops forever. */
let loading: Promise<{ cv: CV }> | null = null;

export function loadOpenCV(): Promise<{ cv: CV }> {
  if (loading) return loading;
  loading = new Promise<{ cv: CV }>((resolve, reject) => {
    const w = window as unknown as { cv?: CV };
    let settled = false;
    const done = (cv: CV) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(timer);
      resolve({ cv });
    };
    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(timer);
      reject(new Error(msg));
    };
    const timer = setTimeout(
      () => fail("OpenCV.js took too long to start. Drag the corners by hand."),
      LOAD_TIMEOUT_MS,
    );
    // Ready only when the wasm runtime has initialised (cv.Mat exists); never touch cv before that.
    const check = () => {
      const cv = w.cv;
      if (cv && typeof cv.Mat === "function") done(cv);
    };
    const poll = setInterval(check, 200);
    const hook = () => {
      const cv = w.cv;
      if (!cv) return fail("OpenCV.js loaded but didn't start.");
      if (typeof cv.Mat === "function") return done(cv);
      const prev = cv.onRuntimeInitialized;
      cv.onRuntimeInitialized = () => {
        try {
          prev?.();
        } finally {
          check();
        }
      };
    };
    if (w.cv) return hook();
    const script = document.createElement("script");
    script.src = OPENCV_URL;
    script.async = true;
    script.onload = hook;
    script.onerror = () => fail("Couldn't download OpenCV.js. Check your connection.");
    document.head.appendChild(script);
  });
  // Let a failure be retried on the next press.
  loading.catch(() => (loading = null));
  return loading;
}

/** RGBA pixels, like ImageData (which is what the browser passes). */
export type ImageLike = { data: Uint8ClampedArray; width: number; height: number };

/** Draw the source scaled to `longSide` and read its pixels. */
function grabFrame(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  longSide: number,
): ImageLike | null {
  const scale = Math.min(1, longSide / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** Runs fn with a tracker that frees every OpenCV Mat it was given, even on errors. */
function withMats<T>(fn: (keep: <M extends { delete(): void }>(m: M) => M) => T): T {
  const mats: { delete(): void }[] = [];
  try {
    return fn((m) => (mats.push(m), m));
  } finally {
    for (const m of mats) {
      try {
        m.delete();
      } catch {
        /* already freed */
      }
    }
  }
}

/**
 * Returns the 4 page corners (normalized 0–1, raw-camera coordinates, TL TR BR BL),
 * or null when no page-shaped quadrilateral is found. Generic paper: page edges.
 */
export async function detectPage(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
): Promise<Corners | null> {
  if (!srcW || !srcH) return null;
  const { cv } = await loadOpenCV();
  const img = grabFrame(source, srcW, srcH, EDGES_LONG_SIDE);
  if (!img) return null;
  try {
    return findPageEdgesInImage(cv, img);
  } catch (e) {
    console.error("page detection failed", e);
    throw new Error("Auto-detect failed. Drag the corners by hand.");
  }
}

export type WhitelinesResult = {
  corners: Corners | null;
  /** Corner codes found (0–4), for the status chip. */
  markers: number;
  via: "markers" | "edges" | null;
};

/**
 * Whitelines paper: find the 4 corner codes and return the page corners
 * (outer corner of each code, TL TR BR BL, normalized raw-camera coordinates).
 * Falls back to page-edge detection when fewer than 4 codes are found and
 * `fallback` is true; `via` says which method answered.
 */
export async function detectWhitelinesPage(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  { fallback = true }: { fallback?: boolean } = {},
): Promise<WhitelinesResult> {
  if (!srcW || !srcH) return { corners: null, markers: 0, via: null };
  const { cv } = await loadOpenCV();
  const img = grabFrame(source, srcW, srcH, WHITELINES_LONG_SIDE);
  if (!img) return { corners: null, markers: 0, via: null };
  let found: WhitelinesResult = { corners: null, markers: 0, via: null };
  try {
    found = findWhitelinesInImage(cv, img);
  } catch (e) {
    console.error("Whitelines detection failed", e);
  }
  if (found.corners || !fallback) return found;
  const edgesImg = grabFrame(source, srcW, srcH, EDGES_LONG_SIDE);
  if (!edgesImg) return found;
  try {
    const edges = findPageEdgesInImage(cv, edgesImg);
    return { corners: edges, markers: found.markers, via: edges ? "edges" : null };
  } catch (e) {
    console.error("page detection failed", e);
    throw new Error("Auto-detect failed. Drag the corners by hand.");
  }
}

/** Grayscale copy of an RGBA image. The caller frees it. */
function toGray(cv: CV, img: ImageLike, keep: <M extends { delete(): void }>(m: M) => M) {
  const src = keep(cv.matFromImageData(img));
  const gray = keep(new cv.Mat());
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  return gray;
}

/**
 * Real Whitelines codes: a rounded square OUTLINE that is slightly LIGHTER than
 * the grey paper (white like the lines, ~5–10 grey levels brighter), with a
 * small light symbol inside. Find them as light rings:
 * 1. keep only thin light structures (white top-hat),
 * 2. keep pixels a few levels brighter than the paper around them,
 * 3. take closed outlines with a clear hole in the middle that fill a square.
 * Returned in pixels of the frame, outer outline as pts.
 */
function lightCodeCandidates(cv: CV, gray: CV): Marker[] {
  return withMats((keep) => {
    const w: number = gray.cols;
    const h: number = gray.rows;
    const blurred = keep(new cv.Mat());
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0); // the ring is 3+ px wide: smoothing keeps it, noise goes
    // White top-hat: the frame minus its "opening" (light details thinner than
    // the kernel removed). What remains are thin light structures only: the
    // code rings, their symbols and the ruled lines; not the page itself, so
    // the bright page edge against a dark desk doesn't light up.
    const k = Math.max(7, Math.round(Math.max(w, h) / 140) | 1); // 9 at 1280 px: wider than a ring's stroke
    const diff = keep(new cv.Mat());
    const kernelTop = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(k, k)));
    cv.morphologyEx(blurred, diff, cv.MORPH_TOPHAT, kernelTop);
    const minArea = Math.max(40, w * h * 0.00004);
    const maxArea = w * h * 0.01;
    const out: Marker[] = [];
    // [brighter than paper by more than `level`, gap-closing kernel size]
    for (const [level, gap] of [
      [1, 3],
      [2, 3],
      [2, 5],
      [4, 3],
    ] as const) {
      const bin = keep(new cv.Mat());
      cv.threshold(diff, bin, level, 255, cv.THRESH_BINARY);
      // Close small gaps in the faint ring.
      const kernel = keep(cv.Mat.ones(gap, gap, cv.CV_8U));
      cv.morphologyEx(bin, bin, cv.MORPH_CLOSE, kernel);
      const contours = keep(new cv.MatVector());
      const hierarchy = keep(new cv.Mat());
      cv.findContours(bin, contours, hierarchy, cv.RETR_CCOMP, cv.CHAIN_APPROX_SIMPLE);
      const hier = hierarchy.data32S as Int32Array;
      const n = contours.size();
      for (let i = 0; i < n; i++) {
        if ((hier[i * 4 + 3] ?? -1) >= 0) continue; // a hole, not an outline
        const c = keep(contours.get(i));
        const area = cv.contourArea(c);
        if (area < minArea || area > maxArea) continue;
        // A ring: its biggest hole is a good part of it.
        let hole = 0;
        for (let j = hier[i * 4 + 2] ?? -1; j >= 0; j = hier[j * 4] ?? -1)
          hole = Math.max(hole, cv.contourArea(keep(contours.get(j))));
        if (hole < 0.2 * area || hole > 0.85 * area) continue;
        const perimeter = cv.arcLength(c, true);
        let approx = keep(new cv.Mat());
        for (const eps of [0.04, 0.06, 0.09]) {
          approx = keep(new cv.Mat());
          cv.approxPolyDP(c, approx, eps * perimeter, true);
          if (approx.rows <= 4) break;
        }
        if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
        // Square-like (rounded corners make the outline ~5–10% smaller than its fitted quad's corners allow).
        const extent = area / Math.max(1, cv.contourArea(approx));
        if (extent < 0.85 || extent > 1.3) continue;
        const rect = cv.minAreaRect(c);
        const rl = Math.max(rect.size.width, rect.size.height);
        const rs = Math.max(1, Math.min(rect.size.width, rect.size.height));
        if (rl / rs > 4) continue;
        const cp = c.data32S as Int32Array;
        const pts: Point[] = [];
        for (let q = 0; q + 1 < cp.length; q += 2) pts.push({ x: cp[q]!, y: cp[q + 1]! });
        const center = {
          x: pts.reduce((s2, p) => s2 + p.x, 0) / pts.length,
          y: pts.reduce((s2, p) => s2 + p.y, 0) / pts.length,
        };
        out.push({ center, pts, area });
      }
    }
    return out;
  });
}

/** Light-ring code candidates in an RGBA frame (pixels). Exported for tests. */
export function findLightCodeCandidates(cv: CV, img: ImageLike): Marker[] {
  return withMats((keep) => lightCodeCandidates(cv, toGray(cv, img, keep)));
}

/**
 * Whitelines detector on one frame: light-ring corner codes, then the strict
 * "can these be one A4 page's codes?" selection. Corners are normalized 0–1.
 */
export function findWhitelinesInImage(cv: CV, img: ImageLike): WhitelinesResult {
  return withMats((keep) => {
    const { width: w, height: h } = img;
    const gray = toGray(cv, img, keep);
    // The same code is found at several thresholds: merge before looking for look-alike grids.
    const markers = dropClustered(dedupeMarkers(lightCodeCandidates(cv, gray)));
    // Near and far codes differ a lot in size at a steep tilt (~30x in area).
    const corners = selectPageFromMarkers(markers, {
      frameArea: w * h,
      frameWidth: w,
      frameHeight: h,
      minAreaShare: 0.02,
      maxAreaRatio: 40,
    });
    if (corners) return { corners: normalizeTo(corners, w, h), markers: 4, via: "markers" };
    return { corners: null, markers: Math.min(3, markers.length), via: null };
  });
}

/** Generic paper: the largest convex 4-sided outline (Canny edges). Corners normalized 0–1. */
export function findPageEdgesInImage(cv: CV, img: ImageLike): Corners | null {
  return withMats((keep) => {
    const { width: w, height: h } = img;
    const src = keep(cv.matFromImageData(img));
    const gray = keep(new cv.Mat());
    const edges = keep(new cv.Mat());
    const kernel = keep(cv.Mat.ones(3, 3, cv.CV_8U));
    const contours = keep(new cv.MatVector());
    const hierarchy = keep(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
    cv.Canny(gray, edges, 50, 150);
    // Close small gaps in the page outline (shadows, fingers on the edge).
    cv.dilate(edges, edges, kernel);
    cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    let best: Point[] | null = null;
    let bestArea = MIN_AREA_SHARE * w * h;
    for (let i = 0; i < contours.size(); i++) {
      const c = keep(contours.get(i));
      const approx = keep(new cv.Mat());
      cv.approxPolyDP(c, approx, 0.02 * cv.arcLength(c, true), true);
      const area = cv.contourArea(approx);
      if (approx.rows === 4 && cv.isContourConvex(approx) && area > bestArea) {
        bestArea = area;
        best = [0, 1, 2, 3].map((k) => ({
          x: approx.data32S[k * 2] / w,
          y: approx.data32S[k * 2 + 1] / h,
        }));
      }
    }
    return best ? orderCorners(best) : null;
  });
}
