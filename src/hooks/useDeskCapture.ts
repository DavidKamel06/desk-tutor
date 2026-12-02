import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SetupMode } from "@/lib/study-data";
import {
  DEFAULT_CORNERS,
  normalizeCorners,
  deskSettingsQuery,
  saveDeskSettings,
  type Corners,
  type DeskSettings,
} from "@/lib/desk-settings";
import { createDeskRenderer, type DeskRenderer } from "@/lib/desk-renderer";
import { outputToSource, warpedSize, type Mat3 } from "@/lib/homography";
import { detectPage, detectWhitelinesPage } from "@/lib/page-detect";
import { createCaptureGate } from "@/lib/whitelines";
import { useBoolPref } from "@/lib/local-prefs";

/** Long side of the output canvas, and therefore of the snapshot sent to the tutor. */
const MAX_OUTPUT_LONG_SIDE = 1600;
const SNAPSHOT_QUALITY = 0.85;
/** Whitelines: look for the corner codes this often until a page is captured. */
const SEARCH_EVERY_MS = 500;
/** "Check my work" fresh capture: check this often, give up after this long. */
const FRESH_EVERY_MS = 250;
const FRESH_TIMEOUT_MS = 6000;

/**
 * Whitelines capture: "searching" for the 4 codes, "steadying" (found, waiting
 * for the page to be held still), "captured" (a still of the page is shown and
 * used for the tutor until "Ta ny bild").
 */
export type TrackingStatus = "off" | "searching" | "steadying" | "captured";

function cameraError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Camera access is blocked. Allow the camera for this site in your browser's address bar, and for your browser in System Settings → Privacy & Security → Camera, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found. Check that one is connected.";
  if (name === "NotReadableError") return "The camera is busy in another app (Zoom, FaceTime…). Close it and try again.";
  return "Couldn't start the camera. Try again, or upload a photo instead.";
}

/**
 * DIY Desk View: camera capture -> output canvas.
 * Corners are stored in raw-camera coordinates per setup mode. The output canvas
 * is rendered with WebGL through a homography that maps the 4 corners onto a
 * flat A4-shaped page ("tilted" and "mirror"; mirror is also flipped vertically).
 * "hold" mode shows the frame as it is. snapshot() returns the warped image.
 */
export function useDeskCapture() {
  const rawVideoRef = useRef<HTMLVideoElement>(null);
  const outputCanvasRef = useRef<HTMLCanvasElement>(null);
  const photoRef = useRef<HTMLImageElement | null>(null);
  const qc = useQueryClient();
  const { data: settings } = useQuery(deskSettingsQuery);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [local, setLocal] = useState<Partial<DeskSettings>>({});

  const mode: SetupMode = local.setup_mode ?? settings?.setup_mode ?? "tilted";
  const deviceId = local.camera_device_id !== undefined ? local.camera_device_id : (settings?.camera_device_id ?? null);
  const cornersByMode = local.corners ?? settings?.corners ?? {};
  const corners: Corners = normalizeCorners(cornersByMode[mode]) ?? DEFAULT_CORNERS;
  // Device prefs in localStorage, shared with the Settings page.
  const [whitelines, setWhitelines] = useBoolPref("whitelines");
  const [removeBackground, setRemoveBackground] = useBoolPref("removeBackground");
  const [tracking, setTracking] = useState<TrackingStatus>("off");
  /** Whitelines: the captured, straightened (and cleaned) page. */
  const [still, setStill] = useState<HTMLCanvasElement | null>(null);
  const [attempt, setAttempt] = useState(0);

  const persist = useCallback(
    (patch: Partial<DeskSettings>) => {
      setLocal((l) => ({ ...l, ...patch }));
      saveDeskSettings(patch)
        .then(() => qc.invalidateQueries({ queryKey: ["user_settings"] }))
        .catch(() => setError("Couldn't save your camera settings."));
    },
    [qc],
  );

  const setMode = useCallback((m: SetupMode) => persist({ setup_mode: m }), [persist]);
  const setCorners = useCallback(
    (c: Corners) => persist({ corners: { ...cornersByMode, [mode]: c } }),
    [persist, cornersByMode, mode],
  );

  const refreshDevices = useCallback(async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
    setDevices(all.filter((d) => d.kind === "videoinput"));
  }, []);

  const stop = useCallback(() => {
    setStream((s) => {
      s?.getTracks().forEach((t) => t.stop());
      return null;
    });
  }, []);

  const start = useCallback(
    async (id?: string | null) => {
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("This browser can't use the camera. Upload a photo instead.");
        return;
      }
      const want = id === undefined ? deviceId : id;
      const base = { width: { ideal: 1920 }, height: { ideal: 1080 } };
      let s: MediaStream;
      try {
        s = await navigator.mediaDevices.getUserMedia({
          video: want ? { ...base, deviceId: { exact: want } } : base,
        });
      } catch (e) {
        // The saved camera may be gone; fall back to the default one.
        if (want && e instanceof DOMException && (e.name === "OverconstrainedError" || e.name === "NotFoundError")) {
          try {
            s = await navigator.mediaDevices.getUserMedia({ video: base });
          } catch (e2) {
            setError(cameraError(e2));
            return;
          }
        } else {
          setError(cameraError(e));
          return;
        }
      }
      stream?.getTracks().forEach((t) => t.stop());
      setPhotoUrl(null);
      photoRef.current = null;
      setStream(s);
      const used = s.getVideoTracks()[0]?.getSettings().deviceId ?? null;
      if (used && used !== deviceId) persist({ camera_device_id: used });
      refreshDevices();
    },
    [deviceId, persist, refreshDevices, stream],
  );

  const chooseCamera = useCallback(
    (id: string) => {
      persist({ camera_device_id: id });
      if (stream) start(id);
    },
    [persist, start, stream],
  );

  const loadPhoto = useCallback(
    (file: File) => {
      stop();
      setError(null);
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        photoRef.current = img;
        setPhotoUrl(url);
      };
      img.onerror = () => setError("That file couldn't be opened as an image.");
      img.src = url;
    },
    [stop],
  );

  // Attach stream to the raw video element.
  useEffect(() => {
    const v = rawVideoRef.current;
    if (v) v.srcObject = stream;
  }, [stream]);

  // Stop the camera when the page unmounts.
  const streamRef = useRef(stream);
  streamRef.current = stream;
  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  /** The current source (camera frame or uploaded photo) and its size; size is 0 until the video has a frame. */
  const currentSource = useCallback((): { src: HTMLVideoElement | HTMLImageElement | null; w: number; h: number } => {
    if (stream) {
      const v = rawVideoRef.current;
      return { src: v, w: v?.videoWidth ?? 0, h: v?.videoHeight ?? 0 };
    }
    const img = photoRef.current;
    return { src: img, w: img?.naturalWidth ?? 0, h: img?.naturalHeight ?? 0 };
  }, [stream]);

  const clean = whitelines && removeBackground;

  // Whitelines capture: instead of following the page live, look for the 4
  // corner codes, wait until the page is held still (two detections in a row
  // that agree), then warp THAT frame once into a still and use it.
  const captureRef = useRef<DeskRenderer | null>(null);
  const frameRef = useRef<HTMLCanvasElement | null>(null);
  const captureStill = useCallback(
    (frame: CanvasImageSource, w: number, h: number, c: Corners): HTMLCanvasElement | null => {
      let r = captureRef.current;
      if (!r || r.lost()) {
        r?.dispose();
        r = createDeskRenderer(document.createElement("canvas"));
        captureRef.current = r;
      }
      if (!r) return null;
      const size = warpedSize(w, h, { maxLong: MAX_OUTPUT_LONG_SIDE });
      r.render(frame as TexImageSource, outputToSource(c, mode === "mirror"), size.width, size.height, clean);
      // Copy out of the WebGL canvas: the capture renderer is reused next time.
      const out = document.createElement("canvas");
      out.width = size.width;
      out.height = size.height;
      out.getContext("2d")?.drawImage(r.canvas, 0, 0);
      return out;
    },
    [mode, clean],
  );

  /**
   * Freeze the current frame into `canvas` (camera) and look for the 4 codes in it,
   * so detection and capture use the same pixels. null when there is no frame yet.
   */
  const detectFrame = useCallback(
    async (canvas: HTMLCanvasElement) => {
      const { src, w, h } = currentSource();
      if (!src || !w || !h) return null;
      let frame: CanvasImageSource = src;
      if (stream) {
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d")?.drawImage(src, 0, 0, w, h);
        frame = canvas;
      }
      const r = await detectWhitelinesPage(frame, w, h, { fallback: false });
      return { frame, w, h, corners: normalizeCorners(r.corners) };
    },
    [currentSource, stream],
  );

  useEffect(() => {
    setStill(null);
    if (!whitelines || (!stream && !photoUrl)) {
      setTracking("off");
      return;
    }
    setTracking("searching");
    let busy = false;
    let alive = true;
    // Capture when the page is held still, or after ~2 s in view regardless.
    const gate = createCaptureGate({ maxWaits: 4 });
    let id = 0;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const d = await detectFrame((frameRef.current ??= document.createElement("canvas")));
        if (!alive || !d) return;
        const { frame, w, h, corners: c } = d;
        if (!c) {
          gate.miss();
          setTracking("searching");
          return;
        }
        // A photo can't move: capture at once. A camera: wait for a still page.
        if (stream) {
          const g = gate.push(c);
          console.info("Whitelines: codes found, moved", g.move === null ? "-" : `${(g.move * 100).toFixed(2)}%`, "->", g.decision);
          if (g.decision === "wait") {
            setTracking("steadying");
            return;
          }
        }
        const out = captureStill(frame, w, h, c);
        if (!out) return;
        clearInterval(id);
        setStill(out);
        setTracking("captured");
      } catch (e) {
        console.error("Whitelines capture failed", e);
      } finally {
        busy = false;
      }
    };
    id = window.setInterval(tick, SEARCH_EVERY_MS);
    tick();
    return () => {
      alive = false;
      clearInterval(id);
    };
    // `attempt` restarts the search ("Ta ny bild").
  }, [whitelines, stream, photoUrl, detectFrame, captureStill, attempt]);

  /** Whitelines: drop the captured page and look for it again. */
  const retake = useCallback(() => setAttempt((n) => n + 1), []);

  // "Check my work": a fresh still of the page as it is now.
  const freshFrameRef = useRef<HTMLCanvasElement | null>(null);
  const snapshotRef = useRef<() => Promise<string>>(async () => {
    throw new Error("Nothing to capture yet");
  });
  const stillRef = useRef(still);
  stillRef.current = still;
  /**
   * With Whitelines and a camera: capture a NEW still (codes found, page held
   * still), show it, and return it as a JPEG. Gives up after FRESH_TIMEOUT_MS and
   * returns the previous still (or the current view); `fresh` says which.
   */
  const freshSnapshot = useCallback(async (): Promise<{ image: string; fresh: boolean }> => {
    if (!whitelines || !stream) return { image: await snapshotRef.current(), fresh: false };
    const canvas = (freshFrameRef.current ??= document.createElement("canvas"));
    const until = Date.now() + FRESH_TIMEOUT_MS;
    const gate = createCaptureGate({ maxWaits: 8 }); // 8 x 250 ms: ~2 s in view at most
    setTracking("searching");
    while (Date.now() < until) {
      try {
        const d = await detectFrame(canvas);
        const c = d?.corners ?? null;
        if (!d || !c) {
          gate.miss();
          setTracking("searching");
        } else if (gate.push(c).decision === "capture") {
          const out = captureStill(d.frame, d.w, d.h, c);
          if (out) {
            setStill(out);
            setTracking("captured");
            return { image: out.toDataURL("image/jpeg", SNAPSHOT_QUALITY), fresh: true };
          }
        } else {
          setTracking("steadying");
        }
      } catch (e) {
        console.error("fresh capture failed", e);
      }
      await new Promise((r) => setTimeout(r, FRESH_EVERY_MS));
    }
    const old = stillRef.current;
    setTracking(old ? "captured" : "searching");
    return { image: old ? old.toDataURL("image/jpeg", SNAPSHOT_QUALITY) : await snapshotRef.current(), fresh: false };
  }, [whitelines, stream, detectFrame, captureStill]);

  // Output pixel -> raw-camera position (manual corners). null = no warp ("hold" mode, or corners on one line).
  const warp = useMemo((): Mat3 | null => {
    if (mode === "hold") return null;
    try {
      return outputToSource(corners, mode === "mirror");
    } catch {
      return null;
    }
  }, [mode, corners]);

  // Draw loop: source -> WebGL warp -> output canvas.
  const rendererRef = useRef<DeskRenderer | null>(null);
  useEffect(() => {
    if (!stream && !photoUrl) return;
    let raf = 0;
    const draw = () => {
      const canvas = outputCanvasRef.current;
      const { src, w, h } = currentSource();
      if (canvas && src && w && h) {
        let r = rendererRef.current;
        if (r?.canvas !== canvas || r.lost()) {
          r?.dispose();
          try {
            r = createDeskRenderer(canvas);
          } catch (e) {
            r = null;
            console.error(e);
          }
          rendererRef.current = r;
          if (!r) {
            setError("The desk view needs WebGL, which is turned off or unavailable in this browser.");
            return;
          }
        }
        if (!r) return;
        if (still) {
          // Whitelines: show the captured page, frozen.
          r.render(still, null, still.width, still.height, false);
          return;
        }
        const size = warp
          ? warpedSize(w, h, { maxLong: MAX_OUTPUT_LONG_SIDE })
          : (() => {
              const s = Math.min(1, MAX_OUTPUT_LONG_SIDE / Math.max(w, h));
              return { width: Math.round(w * s), height: Math.round(h * s) };
            })();
        try {
          r.render(src, warp, size.width, size.height, clean);
        } catch (e) {
          console.error("desk render failed", e);
        }
        if (!stream) return; // a photo only needs one draw per change
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [stream, photoUrl, warp, currentSource, clean, still]);

  useEffect(
    () => () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
      captureRef.current?.dispose();
      captureRef.current = null;
    },
    [],
  );

  /** The warped page as a JPEG data URL (long side at most 1600 px). */
  const snapshot = useCallback(async (): Promise<string> => {
    const c = outputCanvasRef.current;
    if (!c || !c.width || !rendererRef.current) throw new Error("Nothing to capture yet");
    return c.toDataURL("image/jpeg", SNAPSHOT_QUALITY);
  }, []);
  snapshotRef.current = snapshot;

  /** Find the page in the current frame with OpenCV.js (downloaded on first use). */
  const detectCorners = useCallback(async (): Promise<Corners | null> => {
    const { src, w, h } = currentSource();
    if (!src || !w || !h) throw new Error("Connect the desk camera first.");
    if (!whitelines) return detectPage(src, w, h);
    return (await detectWhitelinesPage(src, w, h)).corners;
  }, [currentSource, whitelines]);

  return {
    rawVideoRef,
    outputCanvasRef,
    start,
    stop,
    mode,
    setMode,
    corners,
    setCorners,
    snapshot,
    detectCorners,
    whitelines,
    setWhitelines,
    removeBackground,
    setRemoveBackground,
    tracking,
    retake,
    freshSnapshot,
    // extras for the UI
    stream,
    photoUrl,
    active: Boolean(stream || photoUrl),
    error,
    devices,
    deviceId,
    chooseCamera,
    loadPhoto,
  };
}

export type DeskCapture = ReturnType<typeof useDeskCapture>;
