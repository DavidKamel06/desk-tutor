import { useRef } from "react";
import { AlertCircle, Camera, Hand, ImageUp, Laptop, ScanLine } from "lucide-react";
import type { SetupMode } from "@/lib/study-data";
import type { DeskCapture } from "@/hooks/useDeskCapture";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const SETUPS: { id: SetupMode; title: string; desc: string; icon: typeof Laptop }[] = [
  { id: "tilted", title: "Tilted lid", desc: "Tilt the screen forward so the camera sees the paper in front of the laptop.", icon: Laptop },
  { id: "mirror", title: "Clip-on mirror", desc: "A 45° mirror over the webcam points it at the desk. The image is flipped for you.", icon: ScanLine },
  { id: "hold", title: "Hold page up", desc: "No setup: hold the book or paper up to the camera.", icon: Hand },
];

export function DeskPanel({ desk }: { desk: DeskCapture }) {
  const photoInput = useRef<HTMLInputElement>(null);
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
