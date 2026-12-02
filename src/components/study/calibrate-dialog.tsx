import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DEFAULT_CORNERS, normalizeCorners, type Corners } from "@/lib/desk-settings";
import type { DeskCapture } from "@/hooks/useDeskCapture";

const NAMES = ["Top left", "Top right", "Bottom right", "Bottom left"];

export function CalibrateDialog({ desk, open, onOpenChange }: { desk: DeskCapture; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [draft, setDraft] = useState<Corners>(() => normalizeCorners(desk.corners) ?? DEFAULT_CORNERS);
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const dragging = useRef<number | null>(null);
  const [detecting, setDetecting] = useState(false);

  const autoDetect = async () => {
    setDetecting(true);
    try {
      const found = await desk.detectCorners();
      const ok = normalizeCorners(found);
      if (ok) {
        setDraft(ok);
        toast.success("Page found. Check the corners, then press Done.");
      } else {
        toast("No page found. Try more even light and a darker surface under the paper, or drag the corners by hand.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Auto-detect failed. Drag the corners by hand.");
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    if (open) setDraft(normalizeCorners(desk.corners) ?? DEFAULT_CORNERS);
  }, [open, desk.corners]);

  // Callback ref: attach the stream once when the <video> mounts, not on every render.
  const attachVideo = useCallback(
    (v: HTMLVideoElement | null) => {
      video.current = v;
      if (v && v.srcObject !== desk.stream) v.srcObject = desk.stream;
    },
    [desk.stream],
  );

  const move = (e: React.PointerEvent) => {
    const i = dragging.current;
    const r = box.current?.getBoundingClientRect();
    if (i === null || !r) return;
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setDraft((d) => d.map((p, j) => (j === i ? { x, y } : p)) as Corners);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Calibrate desk</DialogTitle>
          <DialogDescription>Drag the four handles onto the corners of your paper or book.</DialogDescription>
        </DialogHeader>
        <div
          ref={box}
          className="relative w-full touch-none select-none overflow-hidden rounded-lg bg-muted"
          onPointerMove={move}
          onPointerUp={() => (dragging.current = null)}
        >
          {desk.stream ? (
            <video ref={attachVideo} autoPlay playsInline muted className="block w-full" />
          ) : desk.photoUrl ? (
            <img src={desk.photoUrl} alt="Uploaded page" className="block w-full" />
          ) : (
            <div className="flex aspect-video items-center justify-center text-muted-foreground">Connect the desk camera first.</div>
          )}
          <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1 1" preserveAspectRatio="none">
            <polygon
              points={draft.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="color-mix(in oklab, var(--primary) 15%, transparent)"
              stroke="var(--primary)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {draft.map((p, i) => (
            <button
              key={i}
              type="button"
              aria-label={`${NAMES[i]} corner`}
              onPointerDown={(e) => {
                dragging.current = i;
                box.current?.setPointerCapture(e.pointerId);
              }}
              className="absolute size-6 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-paper bg-primary shadow-md active:cursor-grabbing"
              style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
            />
          ))}
        </div>
        <div className="flex justify-between">
          <Button variant="outline" onClick={autoDetect} disabled={detecting || !desk.active}>
            {detecting ? "Detecting…" : "Auto-detect page"}
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setDraft(DEFAULT_CORNERS)}>Reset</Button>
            <Button
              onClick={() => {
                desk.setCorners(draft);
                onOpenChange(false);
              }}
            >
              Done
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
