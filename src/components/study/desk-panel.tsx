import { useEffect, useRef } from "react";
import { Camera, Laptop, ScanLine, Hand } from "lucide-react";
import type { SetupMode } from "@/lib/study-data";
import { cn } from "@/lib/utils";

const SETUPS: { id: SetupMode; title: string; desc: string; icon: typeof Laptop }[] = [
  { id: "tilted", title: "Tilted lid", desc: "Tilt the MacBook screen forward so the camera sees the desk just in front of the keyboard.", icon: Laptop },
  { id: "mirror", title: "Clip-on mirror", desc: "Clip a small mirror over the webcam to look straight down at your page.", icon: ScanLine },
  { id: "hold", title: "Hold page up", desc: "No setup: hold the page up to the camera when you want me to look.", icon: Hand },
];

export function DeskPanel({
  stream,
  setup,
  onSetup,
}: {
  stream: MediaStream | null;
  setup: SetupMode;
  onSetup: (m: SetupMode) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-paper shadow-sm">
      <header className="flex items-center justify-between border-b px-5 py-3">
        <h2 className="text-lg font-medium">Your desk</h2>
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className={cn("size-2 rounded-full", stream ? "bg-primary" : "bg-border")} />
          {stream ? "Live · flattened view" : "Not connected"}
        </span>
      </header>
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-muted/40">
        {stream ? (
          <video
            ref={ref}
            autoPlay
            playsInline
            muted
            className={cn(
              "h-full w-full object-contain",
              setup === "mirror" && "-scale-y-100",
              setup === "tilted" && "[transform:perspective(900px)_rotateX(18deg)]",
            )}
          />
        ) : (
          <div className="paper-grain flex h-full w-full flex-col items-center justify-center p-8">
            <Camera className="mb-3 size-8 text-primary" />
            <h3 className="text-2xl">Set up your desk camera</h3>
            <p className="mb-6 mt-1 max-w-md text-center text-muted-foreground">
              Your MacBook's webcam faces you, so pick how it should see your page.
            </p>
            <div className="grid w-full max-w-2xl grid-cols-3 gap-3">
              {SETUPS.map(({ id, title, desc, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => onSetup(id)}
                  className={cn(
                    "rounded-lg border bg-paper p-4 text-left transition-colors hover:border-primary",
                    setup === id && "border-primary ring-2 ring-primary/20",
                  )}
                >
                  <Icon className="mb-2 size-5 text-primary" />
                  <div className="font-medium">{title}</div>
                  <p className="mt-1 text-sm leading-snug text-muted-foreground">{desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
