import { useEffect, useRef, useState } from "react";
import { AlertCircle, Camera, Check, Loader2, Hand, ImageUp, Laptop, ScanLine } from "lucide-react";
import type { SetupMode } from "@/lib/study-data";
import type { DeskCapture } from "@/hooks/useDeskCapture";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const SETUPS: { id: SetupMode; title: string; desc: string; icon: typeof Laptop }[] = [
  { id: "tilted", title: "Tilted lid", desc: "Tilt the screen forward so the camera sees the paper in front of the laptop.", icon: Laptop },
  { id: "mirror", title: "Clip-on mirror", desc: "A 45° mirror over the webcam points it at the desk. The image is flipped for you.", icon: ScanLine },
  { id: "hold", title: "Hold page up", desc: "No setup: hold the book or paper up to the camera.", icon: Hand },
];

export type FocusRegion = { x: number; y: number; w: number; h: number };

export function DeskPanel({ desk, focus }: { desk: DeskCapture; focus?: FocusRegion | null }) {
  const photoInput = useRef<HTMLInputElement>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  // Map the normalized focus region onto the object-contain'd canvas.
  useEffect(() => {
    const c = desk.outputCanvasRef.current;
    if (!focus || !c || !c.width || !c.height) {
      setBox(null);
      return;
    }
    const scale = Math.min(c.clientWidth / c.width, c.clientHeight / c.height);
    const dw = c.width * scale;
    const dh = c.height * scale;
    const ox = c.offsetLeft + (c.clientWidth - dw) / 2;
    const oy = c.offsetTop + (c.clientHeight - dh) / 2;
    setBox({ left: ox + focus.x * dw, top: oy + focus.y * dh, width: focus.w * dw, height: focus.h * dh });
  }, [focus, desk.outputCanvasRef]);
  const label = desk.stream ? "Live · desk view" : desk.photoUrl ? "Photo" : "Not connected";

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-paper shadow-sm">
      <header className="flex items-center justify-between border-b px-5 py-3">
        <h2 className="text-lg font-medium">Your desk</h2>
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className={cn("size-2 rounded-full", desk.active ? "bg-primary" : "bg-border")} />
          {label}
        </span>
      </header>
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-muted/40">
        <canvas
          ref={desk.outputCanvasRef}
          aria-label="Desk view"
          className={cn("h-full w-full object-contain", !desk.active && "hidden")}
        />
        {desk.active && desk.tracking !== "off" && (
          <div className="absolute left-3 top-3 flex items-center gap-2">
            <span
              role="status"
              className={cn(
                "flex items-center gap-1.5 rounded-full border bg-paper/95 px-3 py-1 text-sm shadow-sm",
                desk.tracking === "captured" ? "border-primary/40 text-foreground" : "text-muted-foreground",
              )}
            >
              {desk.tracking === "captured" ? (
                <>Whitelines-sida fångad <Check className="size-4 text-primary" /></>
              ) : desk.tracking === "steadying" ? (
                <><Loader2 className="size-4 animate-spin" /> Sidan hittad, håll still…</>
              ) : (
                <><Loader2 className="size-4 animate-spin" /> Letar efter hörnkoderna…</>
              )}
            </span>
            {desk.tracking === "captured" && (
              <Button size="sm" variant="outline" className="h-7 rounded-full bg-paper/95" onClick={desk.retake}>
                <Camera className="size-3.5" /> Ta ny bild
              </Button>
            )}
          </div>
        )}
        {box && desk.active && (
          <div
            aria-hidden
            className="pointer-events-none absolute rounded-md border-[3px] border-primary shadow-[0_0_0_9999px_color-mix(in_oklab,var(--foreground)_25%,transparent)] animate-in fade-in zoom-in-95 duration-500"
            style={box}
          >
            <div className="absolute inset-0 animate-pulse rounded-sm bg-primary/10" />
          </div>
        )}
        <video
          ref={desk.rawVideoRef}
          autoPlay
          playsInline
          muted
          aria-label="Raw camera"
          className={cn(
            "absolute bottom-3 right-3 w-40 rounded-md border-2 border-paper shadow-md",
            !desk.stream && "hidden",
          )}
        />
        {!desk.active && (
          <div className="paper-grain absolute inset-0 flex flex-col items-center justify-center overflow-y-auto p-8">
            <Camera className="mb-3 size-8 text-primary" />
            <h3 className="text-2xl">Set up your desk camera</h3>
            <p className="mb-6 mt-1 max-w-md text-center text-muted-foreground">
              Your MacBook's webcam faces you, so pick how it should see your page.
            </p>
            <div className="grid w-full max-w-2xl grid-cols-3 gap-3">
              {SETUPS.map(({ id, title, desc, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => desk.setMode(id)}
                  aria-pressed={desk.mode === id}
                  className={cn(
                    "rounded-lg border bg-paper p-4 text-left transition-colors hover:border-primary",
                    desk.mode === id && "border-primary ring-2 ring-primary/20",
                  )}
                >
                  <Icon className="mb-2 size-5 text-primary" />
                  <div className="font-medium">{title}</div>
                  <p className="mt-1 text-sm leading-snug text-muted-foreground">{desc}</p>
                </button>
              ))}
            </div>
            {desk.error && (
              <p role="alert" className="mt-5 flex max-w-xl items-start gap-2 rounded-md border border-destructive/40 bg-paper px-4 py-3 text-sm text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                {desk.error}
              </p>
            )}
            <Button variant="ghost" className="mt-4" onClick={() => photoInput.current?.click()}>
              <ImageUp className="size-4" /> Upload a photo
            </Button>
          </div>
        )}
        <input
          ref={photoInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) desk.loadPhoto(f);
            e.target.value = "";
          }}
        />
      </div>
    </section>
  );
}
