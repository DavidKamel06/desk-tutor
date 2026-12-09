/**
 * Live coaching while the Claude desktop tool looks for the notebook: turns
 * "where is the page in the camera frame" into a short instruction
 * ("Higher, to the left", "Further back", "Keep still"). Pure; tested in
 * src/test/page-guidance.test.ts.
 *
 * Directions are from the student's point of view in the mirrored preview
 * (like a selfie): a page at the left of the raw camera frame is on the
 * student's right, so it needs to move "to the left" back to the middle.
 */
import type { Corners } from "@/lib/desk-settings";
import { polygonArea } from "@/lib/whitelines";

export type GuidanceLevel =
  /** Nothing usable in view. */
  | "none"
  /** Page seen, but it must move. */
  | "adjust"
  /** Page in a good place, wait while it is held still. */
  | "hold"
  /** Captured. */
  | "done";

export type Guidance = { level: GuidanceLevel; text: string };

/** Page area (share of the frame) outside which the student is told to move closer or back. */
export const MIN_AREA = 0.14;
export const MAX_AREA = 0.75;
/** How far the page centre may be off the middle before we say so (share of the frame). */
const CENTER_TOL = 0.14;
/** A corner closer than this to the frame edge means the page may be cut off. */
const EDGE_MARGIN = 0.01;

export type GuidanceInput = {
  /** Page corners (normalized 0–1, raw camera frame), or null when nothing was found. */
  corners: Corners | null;
  /** True when found via the corner codes, false when only the paper outline was. */
  viaCodes?: boolean;
  /** Biggest corner movement since the previous frame (normalized), if known. */
  move?: number | null;
  /** Movement above this counts as "moving" (same value as the capture gate). */
  steadyTol?: number;
};

export function guidePage({
  corners,
  viaCodes = true,
  move = null,
  steadyTol = 0.015,
}: GuidanceInput): Guidance {
  if (!corners) return { level: "none", text: "Hold the notebook up to the camera" };

  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const area = Math.abs(polygonArea(corners));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const cutOff =
    Math.min(...xs) < EDGE_MARGIN ||
    Math.min(...ys) < EDGE_MARGIN ||
    Math.max(...xs) > 1 - EDGE_MARGIN ||
    Math.max(...ys) > 1 - EDGE_MARGIN;

  if (area > MAX_AREA || (cutOff && area > 0.4))
    return { level: "adjust", text: "Further back" };
  if (area < MIN_AREA) return { level: "adjust", text: "Closer" };

  // Page low in the frame: lift it. Page on the left of the raw frame = on the
  // student's right in the mirror: move it to the left.
  const vertical = cy - 0.5 > CENTER_TOL ? "higher" : 0.5 - cy > CENTER_TOL ? "lower" : "";
  const horizontal =
    0.5 - cx > CENTER_TOL ? "to the left" : cx - 0.5 > CENTER_TOL ? "to the right" : "";
  if (vertical || horizontal) {
    const text = [vertical, horizontal].filter(Boolean).join(", ");
    return { level: "adjust", text: text[0]!.toUpperCase() + text.slice(1) };
  }
  if (cutOff) return { level: "adjust", text: "Further back, a corner is cut off" };

  if (!viaCodes)
    return { level: "adjust", text: "Hold it flat, all four corner marks in view" };
  if (move != null && move > steadyTol) return { level: "hold", text: "Keep still" };
  return { level: "hold", text: "Keep still, scanning" };
}
