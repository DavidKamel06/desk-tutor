/**
 * "Auto-detect page": finds the paper in a camera frame with OpenCV.js.
 * OpenCV.js is ~10 MB, so it is only downloaded the first time the button is
 * pressed, never on page load.
 */
import type { Corners } from "@/lib/desk-settings";
import { orderCorners } from "@/lib/homography";

const OPENCV_URL = "https://docs.opencv.org/4.10.0/opencv.js";
/** Work on a downscaled frame: faster, and small text no longer produces edges. */
const DETECT_LONG_SIDE = 640;
/** Ignore quadrilaterals smaller than this share of the frame. */
const MIN_AREA_SHARE = 0.1;

// OpenCV.js ships no TypeScript types; keep the untyped surface in this file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;

let loading: Promise<CV> | null = null;

export function loadOpenCV(): Promise<CV> {
  if (loading) return loading;
  loading = new Promise<CV>((resolve, reject) => {
    const w = window as unknown as { cv?: CV };
    const ready = () => {
      const cv = w.cv;
      if (cv?.Mat) return resolve(cv);
      // Some builds expose a Promise, others a Module that calls back when the wasm is ready.
      if (cv instanceof Promise) return cv.then(resolve, reject);
      if (cv) cv.onRuntimeInitialized = () => resolve(cv);
      else reject(new Error("OpenCV.js loaded but didn't start"));
    };
    if (w.cv) return ready();
    const script = document.createElement("script");
    script.src = OPENCV_URL;
    script.async = true;
    script.onload = ready;
    script.onerror = () => reject(new Error("Couldn't download OpenCV.js. Check your connection."));
    document.head.appendChild(script);
  });
  // Let a failed download be retried on the next press.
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
  const cv = await loadOpenCV();

  const scale = Math.min(1, DETECT_LONG_SIDE / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, w, h);

  const src = cv.imread(canvas);
  const gray = new cv.Mat();
  const edges = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  try {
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
    src.delete();
    gray.delete();
    edges.delete();
    kernel.delete();
    contours.delete();
    hierarchy.delete();
  }
}
