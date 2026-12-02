import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SetupMode } from "@/lib/study-data";
import {
  DEFAULT_CORNERS,
  deskSettingsQuery,
  saveDeskSettings,
  type Corners,
  type DeskSettings,
} from "@/lib/desk-settings";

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
 * Corners are stored in raw-camera coordinates per setup mode; the perspective
 * warp from those corners is still TODO — for now the canvas draws the raw frame,
 * flipped vertically in mirror mode.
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
  const corners: Corners = cornersByMode[mode] ?? DEFAULT_CORNERS;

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

  // Draw loop: source -> output canvas.
  useEffect(() => {
    if (!stream && !photoUrl) return;
    let raf = 0;
    const draw = () => {
      const canvas = outputCanvasRef.current;
      const video = rawVideoRef.current;
      const src: CanvasImageSource | null = stream ? video : photoRef.current;
      const w = stream ? (video?.videoWidth ?? 0) : (photoRef.current?.naturalWidth ?? 0);
      const h = stream ? (video?.videoHeight ?? 0) : (photoRef.current?.naturalHeight ?? 0);
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx && src && w && h) {
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        ctx.save();
        if (mode === "mirror") {
          ctx.translate(0, h);
          ctx.scale(1, -1);
        }
        ctx.drawImage(src, 0, 0, w, h);
        ctx.restore();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [stream, photoUrl, mode]);

  const snapshot = useCallback(async (): Promise<string> => {
    const c = outputCanvasRef.current;
    if (!c || !c.width) throw new Error("Nothing to capture yet");
    return c.toDataURL("image/jpeg", 0.9);
  }, []);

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
