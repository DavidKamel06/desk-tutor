/**
 * "Auto-detect page": finds the paper in a camera frame with OpenCV.js.
 * OpenCV.js is ~10 MB, so it is only downloaded the first time the button is
 * pressed, never on page load.
 */
import type { Corners } from "@/lib/desk-settings";
import { orderCorners } from "@/lib/homography";
import { selectPageFromMarkers, type Marker } from "@/lib/whitelines";

const OPENCV_URL = "https://docs.opencv.org/4.10.0/opencv.js";
/** Work on a downscaled frame: faster, and small text no longer produces edges. */
const DETECT_LONG_SIDE = 640;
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

function loadOpenCV(): Promise<{ cv: CV }> {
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
    const timer = setTimeout(() => fail("OpenCV.js took too long to start. Drag the corners by hand."), LOAD_TIMEOUT_MS);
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

/**
 * Returns the 4 page corners (normalized 0–1, raw-camera coordinates, TL TR BR BL),
 * or null when no page-shaped quadrilateral is found.
 */
export async function detectPage(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
): Promise<Corners | null> {
  if (!srcW || !srcH) return null;
  const { cv } = await loadOpenCV();
  try {
    return findPage(cv, source, srcW, srcH);
  } catch (e) {
    console.error("page detection failed", e);
    throw new Error("Auto-detect failed. Drag the corners by hand.");
  }
}

export type WhitelinesResult = { corners: Corners | null; markers: number; via: "qr" | "markers" | "edges" | null };

/**
 * Whitelines paper: find the 4 square corner codes and return the page corners
 * (outer corner of each code, TL TR BR BL, normalized raw-camera coordinates).
 * Falls back to generic page-edge detection when fewer than 4 codes are found
 * and `fallback` is true; `via` says which method answered.
 */
export async function detectWhitelinesPage(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  { fallback = true }: { fallback?: boolean } = {},
): Promise<WhitelinesResult> {
  if (!srcW || !srcH) return { corners: null, markers: 0, via: null };
  const { cv } = await loadOpenCV();
  let found: { corners: Corners | null; markers: number; via: "qr" | "markers" | null } = { corners: null, markers: 0, via: null };
  try {
    found = findWhitelines(cv, source, srcW, srcH);
  } catch (e) {
    console.error("Whitelines detection failed", e);
  }
  if (found.corners || !fallback) return found;
  try {
    const edges = findPage(cv, source, srcW, srcH);
    return { corners: edges, markers: found.markers, via: edges ? "edges" : null };
  } catch (e) {
    console.error("page detection failed", e);
    throw new Error("Auto-detect failed. Drag the corners by hand.");
  }
}

function findWhitelines(cv: CV, source: CanvasImageSource, srcW: number, srcH: number) {
  const scale = Math.min(1, WHITELINES_LONG_SIDE / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { corners: null, markers: 0, via: null };
  ctx.drawImage(source, 0, 0, w, h);

  const mats: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(m: T) => (mats.push(m), m);
  const norm = (x: number, y: number) => ({ x: x / w, y: y / h });
  try {
    const src = keep(cv.imread(canvas));
    const gray = keep(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

    // 1) Real QR codes, when this OpenCV.js build has the detector.
    if (typeof cv.QRCodeDetector === "function") {
      try {
        const qr = keep(new cv.QRCodeDetector());
        const pts = keep(new cv.Mat());
        if (typeof qr.detectMulti === "function" && qr.detectMulti(gray, pts) && pts.data32F?.length >= 32) {
          const ms: Marker[] = [];
          for (let k = 0; k + 8 <= pts.data32F.length; k += 8) {
            const q = [0, 1, 2, 3].map((j) => norm(pts.data32F[k + j * 2], pts.data32F[k + j * 2 + 1]));
            const c = { x: q.reduce((s, p) => s + p.x, 0) / 4, y: q.reduce((s, p) => s + p.y, 0) / 4 };
            ms.push({ center: c, pts: q, area: 1 });
          }
          if (ms.length === 4) {
            const corners = selectPageFromMarkers(ms);
            if (corners) return { corners, markers: 4, via: "qr" as const };
          }
        }
      } catch {
        /* not a usable QR detector in this build; use the contour method */
      }
    }

    // 2) Square dark codes with nested contours (finder-pattern-like).
    const bin = keep(new cv.Mat());
    cv.GaussianBlur(gray, gray, new cv.Size(3, 3), 0);
    const block = Math.max(15, Math.round(Math.max(w, h) / 40) | 1);
    cv.adaptiveThreshold(gray, bin, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, block, 12);
    const contours = keep(new cv.MatVector());
    const hierarchy = keep(new cv.Mat());
    cv.findContours(bin, contours, hierarchy, cv.RETR_TREE, cv.CHAIN_APPROX_SIMPLE);
    const hier = hierarchy.data32S as Int32Array;
    const minArea = Math.max(30, w * h * 0.00003);
    const maxArea = w * h * 0.02;
    const candidates: Marker[] = [];
    for (let i = 0; i < contours.size(); i++) {
      if ((hier[i * 4 + 2] ?? -1) < 0) continue; // needs a nested child contour
      const c = contours.get(i);
      const approx = new cv.Mat();
      const hull = new cv.Mat();
      try {
        const area = cv.contourArea(c);
        if (area < minArea || area > maxArea) continue;
        cv.approxPolyDP(c, approx, 0.06 * cv.arcLength(c, true), true);
        if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
        cv.convexHull(c, hull);
        const solidity = area / Math.max(1, cv.contourArea(hull));
        if (solidity < 0.85) continue;
        const rect = cv.minAreaRect(c);
        const rw = Math.max(rect.size.width, rect.size.height);
        const rh = Math.max(1, Math.min(rect.size.width, rect.size.height));
        if (rw / rh > 4) continue; // square, allowing steep foreshortening
        const pts = [0, 1, 2, 3].map((k) => norm(approx.data32S[k * 2], approx.data32S[k * 2 + 1]));
        const center = { x: pts.reduce((s, p) => s + p.x, 0) / 4, y: pts.reduce((s, p) => s + p.y, 0) / 4 };
        candidates.push({ center, pts, area: area / (w * h) });
      } finally {
        approx.delete();
        hull.delete();
        c.delete();
      }
    }
    const corners = selectPageFromMarkers(candidates, { minAreaShare: 0.03 });
    return { corners, markers: Math.min(4, candidates.length), via: corners ? ("markers" as const) : null };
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

function findPage(cv: CV, source: CanvasImageSource, srcW: number, srcH: number): Corners | null {
  const scale = Math.min(1, DETECT_LONG_SIDE / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);

  const mats: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(m: T) => (mats.push(m), m);
  try {
    const src = keep(cv.imread(canvas));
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

    let best: { x: number; y: number }[] | null = null;
    let bestArea = MIN_AREA_SHARE * w * h;
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      const approx = new cv.Mat();
      try {
        cv.approxPolyDP(c, approx, 0.02 * cv.arcLength(c, true), true);
        const area = cv.contourArea(approx);
        if (approx.rows === 4 && cv.isContourConvex(approx) && area > bestArea) {
          bestArea = area;
          best = [0, 1, 2, 3].map((k) => ({
            x: approx.data32S[k * 2] / w,
            y: approx.data32S[k * 2 + 1] / h,
          }));
        }
      } finally {
        approx.delete();
        c.delete();
      }
    }
    return best ? orderCorners(best) : null;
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
