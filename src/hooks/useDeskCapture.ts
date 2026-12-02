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
import { createCornerSmoother } from "@/lib/whitelines";
import { useBoolPref } from "@/lib/local-prefs";

/** Long side of the output canvas, and therefore of the snapshot sent to the tutor. */
const MAX_OUTPUT_LONG_SIDE = 1600;
const SNAPSHOT_QUALITY = 0.85;
/** Whitelines live tracking: re-detect the corner codes this often. */
const TRACK_EVERY_MS = 1500;

export type TrackingStatus = "off" | "searching" | "found";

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
  const [tracked, setTracked] = useState<Corners | null>(null);
  const [tracking, setTracking] = useState<TrackingStatus>("off");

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

  // Whitelines live tracking: re-detect the corner codes in the background while
  // the camera runs; the warp only changes when all 4 codes were found.
  const smoother = useMemo(() => createCornerSmoother({ minJump: 0.01, window: 3 }), []);
  useEffect(() => {
    smoother.reset();
    setTracked(null);
    if (!whitelines || (!stream && !photoUrl)) {
      setTracking("off");
      return;
    }
    setTracking("searching");
    let busy = false;
    let alive = true;
    const tick = async () => {
      if (busy) return;
      const { src, w, h } = currentSource();
      if (!src || !w || !h) return;
      busy = true;
      try {
        const r = await detectWhitelinesPage(src, w, h, { fallback: false });
        if (!alive) return;
        const c = normalizeCorners(r.corners);
        if (c) {
          setTracked(smoother.push(c));
          setTracking("found");
        } else {
          // Codes covered (a hand, the pen) or out of view: keep warping with the
          // last good corners, but say we're looking.
          setTracking("searching");
        }
      } catch (e) {
        console.error("Whitelines tracking failed", e);
      } finally {
        busy = false;
      }
    };
    // A camera is re-checked every 1.5 s; a photo once it has loaded.
    const id = setInterval(() => {
      if (stream || !smoother.current()) tick();
    }, TRACK_EVERY_MS);
    tick();
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [whitelines, stream, photoUrl, smoother, currentSource]);

  const effectiveCorners = whitelines && tracked ? tracked : corners;
  const clean = whitelines && removeBackground;

  // Output pixel -> raw-camera position. null = no warp ("hold" mode without tracked codes, or corners on one line).
  const warp = useMemo((): Mat3 | null => {
    if (mode === "hold" && !(whitelines && tracked)) return null;
    try {
      return outputToSource(effectiveCorners, mode === "mirror");
    } catch {
      return null;
    }
  }, [mode, effectiveCorners, whitelines, tracked]);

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
  }, [stream, photoUrl, warp, currentSource, clean]);

  useEffect(
    () => () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
    },
    [],
  );

  /** The warped page as a JPEG data URL (long side at most 1600 px). */
  const snapshot = useCallback(async (): Promise<string> => {
    const c = outputCanvasRef.current;
    if (!c || !c.width || !rendererRef.current) throw new Error("Nothing to capture yet");
    return c.toDataURL("image/jpeg", SNAPSHOT_QUALITY);
  }, []);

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
