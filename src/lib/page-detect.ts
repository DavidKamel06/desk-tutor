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
  dropClustered,
  normalizeTo,
  polygonArea,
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
  via: "markers" | "qr" | "edges" | null;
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
 * How dark a blob is against the paper around it: the mean of the darkest
 * quarter of its bounding box over the mean of the brightest half of a ring
 * around it. Printed codes are ~0.15–0.53; blurred pen strokes ~0.5–0.8.
 */
function darkness(g: Uint8Array, w: number, h: number, pts: Point[], side: number): number {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(...xs)));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(...ys)));
  const pad = Math.max(3, Math.round(side * 0.8));
  const inside: number[] = [];
  const ring: number[] = [];
  for (let y = Math.max(0, y0 - pad); y <= Math.min(h - 1, y1 + pad); y++)
    for (let x = Math.max(0, x0 - pad); x <= Math.min(w - 1, x1 + pad); x++) {
      const v = g[y * w + x]!;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) inside.push(v);
      else ring.push(v);
    }
  if (!inside.length || !ring.length) return 1;
  inside.sort((p, q) => p - q);
  ring.sort((p, q) => q - p);
  const mean = (v: number[], n: number) => v.slice(0, n).reduce((s2, x) => s2 + x, 0) / n;
  const dark = mean(inside, Math.max(1, inside.length >> 2));
  const bright = mean(ring, Math.max(1, ring.length >> 1));
  return dark / Math.max(1, bright);
}

/** Largest darkness() a corner code may have. */
const MAX_DARKNESS = 0.56;

/**
 * Square, dark, filled blobs that could be corner codes, in pixels of the frame.
 * At webcam resolution a code's inner pattern blurs away, so holes are allowed
 * but not required. What rules out handwriting: the blob must fill the square
 * fitted to it (round loops don't), be mostly ink (drawn boxes aren't), and be
 * much darker than the paper around it (blurred pen strokes aren't).
 * Runs the threshold at two block sizes: the smaller one keeps a far code apart
 * from the dark desk right next to the page edge.
 */
function markerCandidatesFromGray(cv: CV, gray: CV): Marker[] {
  return withMats((keep) => {
    const w: number = gray.cols;
    const h: number = gray.rows;
    const g = gray.data as Uint8Array;
    const blurred = keep(new cv.Mat());
    cv.GaussianBlur(gray, blurred, new cv.Size(3, 3), 0);
    const minArea = Math.max(20, w * h * 0.00002); // a far code at a steep tilt: ~11 x 5 px at 1280
    const maxArea = w * h * 0.01;
    const out: Marker[] = [];
    const long = Math.max(w, h);
    for (const block of [
      Math.max(15, Math.round(long / 40) | 1),
      Math.max(11, Math.round(long / 90) | 1),
    ]) {
      const bin = keep(new cv.Mat());
      cv.adaptiveThreshold(
        blurred,
        bin,
        255,
        cv.ADAPTIVE_THRESH_MEAN_C,
        cv.THRESH_BINARY_INV,
        block,
        10,
      );
      const contours = keep(new cv.MatVector());
      const hierarchy = keep(new cv.Mat());
      cv.findContours(bin, contours, hierarchy, cv.RETR_TREE, cv.CHAIN_APPROX_SIMPLE);
      const hier = hierarchy.data32S as Int32Array;
      const parent = (i: number) => hier[i * 4 + 3] ?? -1;
      const firstChild = (i: number) => hier[i * 4 + 2] ?? -1;
      const next = (i: number) => hier[i * 4] ?? -1;
      const depth = (i: number) => {
        let d = 0;
        for (let p = parent(i); p >= 0; p = parent(p)) d++;
        return d;
      };
      const n = contours.size();
      for (let i = 0; i < n; i++) {
        // Even depth = outer boundary of an ink region; odd depth = a hole in one.
        if (depth(i) % 2 !== 0) continue;
        const c = keep(contours.get(i));
        const area = cv.contourArea(c);
        if (area < minArea || area > maxArea) continue;
        // Fit a quad; a small code's outline is jagged, so loosen the fit until it gives 4 points.
        const perimeter = cv.arcLength(c, true);
        let approx = keep(new cv.Mat());
        for (const eps of [0.05, 0.08, 0.12]) {
          approx = keep(new cv.Mat());
          cv.approxPolyDP(c, approx, eps * perimeter, true);
          if (approx.rows <= 4) break;
        }
        if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
        // Square-like: the blob's area matches its fitted quad. Blur rounds a small
        // code's corners (extent up to ~1.25, ~1.5 when only a few pixels wide); a
        // round loop's 4-point fit is the inscribed square, so the loop is ~1.57x
        // bigger and fails here. Tiny blobs get more room; darkness() below keeps
        // tiny ink dots out.
        const extent = area / Math.max(1, cv.contourArea(approx));
        if (extent < 0.85 || extent > (area < 100 ? 1.55 : 1.38)) continue;
        const rect = cv.minAreaRect(c);
        const rl = Math.max(rect.size.width, rect.size.height);
        const rs = Math.max(1, Math.min(rect.size.width, rect.size.height));
        if (rl / rs > 4) continue; // allows steep foreshortening
        // Mostly ink: subtract the holes (direct children).
        let holes = 0;
        for (let k = firstChild(i); k >= 0; k = next(k))
          holes += cv.contourArea(keep(contours.get(k)));
        if ((area - holes) / area < 0.35) continue;
        const quad: Point[] = [0, 1, 2, 3].map((k) => ({
          x: approx.data32S[k * 2],
          y: approx.data32S[k * 2 + 1],
        }));
        if (darkness(g, w, h, quad, Math.sqrt(area)) > MAX_DARKNESS) continue;
        const center = {
          x: quad.reduce((s2, p) => s2 + p.x, 0) / 4,
          y: quad.reduce((s2, p) => s2 + p.y, 0) / 4,
        };
        // Keep the whole outline: the outer corner is its point farthest from the page centre,
        // which is more exact than a vertex of the fitted quad when the code is a few pixels wide.
        const cp = c.data32S as Int32Array;
        const pts: Point[] = [];
        for (let k = 0; k + 1 < cp.length; k += 2) pts.push({ x: cp[k]!, y: cp[k + 1]! });
        out.push({ center, pts, area });
      }
    }
    return out;
  });
}

/** Marker candidates in an RGBA frame (pixels). Exported for tests. */
export function findMarkerCandidates(cv: CV, img: ImageLike): Marker[] {
  return withMats((keep) => markerCandidatesFromGray(cv, toGray(cv, img, keep)));
}

/** Corner codes via OpenCV's QR detector, for builds and papers where it works. */
function findQrMarkers(cv: CV, img: ImageLike): Marker[] {
  if (typeof cv.QRCodeDetector !== "function") return [];
  return withMats((keep) => {
    const src = keep(cv.matFromImageData(img));
    const gray = keep(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    const qr = keep(new cv.QRCodeDetector());
    const pts = keep(new cv.Mat());
    if (typeof qr.detectMulti !== "function" || !qr.detectMulti(gray, pts)) return [];
    const f = pts.data32F as Float32Array;
    const out: Marker[] = [];
    for (let k = 0; k + 8 <= f.length; k += 8) {
      const q = [0, 1, 2, 3].map((j) => ({ x: f[k + j * 2]!, y: f[k + j * 2 + 1]! }));
      const center = {
        x: q.reduce((s, p) => s + p.x, 0) / 4,
        y: q.reduce((s, p) => s + p.y, 0) / 4,
      };
      out.push({ center, pts: q, area: Math.abs(polygonArea(q)) });
    }
    return out;
  });
}

/**
 * Whitelines detector on one frame: contour markers first (fast), OpenCV's
 * QR detector if that finds fewer than 4. Corners are normalized 0–1.
 */
export function findWhitelinesInImage(cv: CV, img: ImageLike): WhitelinesResult {
  return withMats((keep) => {
    const { width: w, height: h } = img;
    const gray = toGray(cv, img, keep);
    // Near and far codes differ a lot in size at a steep tilt (~30x in area).
    const select = (ms: Marker[]) =>
      selectPageFromMarkers(ms, {
        frameArea: w * h,
        frameWidth: w,
        frameHeight: h,
        minAreaShare: 0.02,
        maxAreaRatio: 40,
      });
    const markers = dropClustered(markerCandidatesFromGray(cv, gray));
    const corners = select(markers);
    if (corners) return { corners: normalizeTo(corners, w, h), markers: 4, via: "markers" };
    try {
      const qr = findQrMarkers(cv, img);
      const viaQr = qr.length >= 4 ? select(qr) : null;
      if (viaQr) return { corners: normalizeTo(viaQr, w, h), markers: 4, via: "qr" };
    } catch {
      /* no usable QR detector in this build */
    }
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
