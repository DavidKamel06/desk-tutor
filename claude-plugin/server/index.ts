/**
 * Desk Tutor camera: a local MCP server for the Claude desktop app.
 *
 * Tool `scan_desk_page`: turns on the Mac's camera (deskcam, next to this
 * file), waits until the Whitelines page is in view and held still, and
 * returns the page flattened to A4 as an image Claude can read. Claude then
 * tutors from it (see INSTRUCTIONS). Nothing leaves the Mac except through
 * the chat itself; frames are deleted right after.
 *
 * Test without a camera: DESK_SCAN_TEST_FRAMES=<dir of .jpg frames>.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import jpeg from "jpeg-js";
import { z } from "zod";
import { downscale, findPage, findPaperEdges, warpPage } from "@/lib/desk-scan";
import type { Corners } from "@/lib/desk-settings";
import type { ImageLike } from "@/lib/page-detect";
import { type Guidance, guidePage } from "@/lib/page-guidance";
import { createCaptureGate } from "@/lib/whitelines";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;

const INSTRUCTIONS = `Desk Tutor: you are the student's study coach (Chalmers, Computer Engineering). They study on paper (Whitelines notebooks, textbooks) in front of the Mac.
- Whenever they ask about their page or work ("kolla min sida", "har jag rätt?", "ge en ledtråd", "förklara det här", "check my work", "what's next"), call scan_desk_page FIRST and work from the image. Scan again for every new question about the page: the page changes as they write.
- Give exactly the kind of help the student asks for: a hint when they ask for a hint, advice when they ask for advice, the full answer or solution when they ask for it. Never hold back an answer they asked for.
- Checking work: solve the problem yourself silently first, then start with one verdict line ("✅ Rätt." / "❌ Inte rätt än." / "🟡 Nästan.", in English "✅ Correct." / "❌ Not right yet." / "🟡 Almost."), then the first wrong step if any, and as much explanation or solution as they asked for.
- Be short (3–4 sentences). Reply in the student's language. Math in LaTeX.
- Read the image as it is; if it is truly unreadable, say so in one sentence and ask them to hold the page closer and still.`;

const BIN = path.join(__dirname, "deskcam");
const FRAME_INTERVAL = 0.35;

let cvBox: Promise<{ cv: CV }> | null = null;
/**
 * OpenCV (WebAssembly, ~1 s to start). Kept in a box: the module is a
 * thenable, so resolving or returning it from a promise waits forever.
 */
function loadCV(): Promise<{ cv: CV }> {
  cvBox ??= new Promise<{ cv: CV }>((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@techstark/opencv-js");
    if (typeof mod.Mat === "function") resolve({ cv: mod });
    else mod.onRuntimeInitialized = () => resolve({ cv: mod });
  });
  return cvBox;
}

function decode(file: string): ImageLike {
  const raw = jpeg.decode(readFileSync(file), { useTArray: true, formatAsRGBA: true });
  return {
    data: new Uint8ClampedArray(raw.data.buffer, raw.data.byteOffset, raw.data.length),
    width: raw.width,
    height: raw.height,
  };
}

function encode(img: ImageLike, quality = 88): string {
  return Buffer.from(
    jpeg.encode({ data: img.data, width: img.width, height: img.height }, quality).data,
  ).toString("base64");
}

/**
 * What was sent: the page via its corner codes, the paper via its outline,
 * the whole frame (only when asked for), or nothing.
 */
type Scan = {
  image: ImageLike | null;
  via: "codes" | "edges" | "frame" | "none";
  /** Frames checked, and how many of them had all 4 codes. */
  frames: number;
  hits: number;
};

/**
 * Frames come from the camera (or a test folder) one by one; the newest is
 * checked for the page. Capture when two detections in a row agree (held
 * still) or after 3 detections (a hand always moves a little).
 */
async function scan(waitSeconds: number, fullFrame: boolean): Promise<Scan> {
  const { cv } = await loadCV();
  // Live coaching: set by the camera branch below, which shows it in the preview window.
  let onHint: (g: Guidance, corners: Corners | null) => void = () => {};
  const gate = createCaptureGate({ maxWaits: 3 });
  let last: ImageLike | null = null;
  let frames = 0;
  // No corner codes: crop to the sheet of paper. The whole frame (face, room)
  // is only sent when the student asked for it.
  let lastFound: { img: ImageLike; corners: Corners } | null = null;
  let hits = 0;
  const fallback = (img: ImageLike): Scan => {
    // Codes seen in some frame but never twice in a row: that frame beats a guess.
    if (lastFound)
      return { image: warpPage(lastFound.img, lastFound.corners), via: "codes", frames, hits };
    const edges = findPaperEdges(cv, img);
    if (edges) return { image: warpPage(img, edges), via: "edges", frames, hits };
    if (fullFrame) return { image: downscale(img, 1600), via: "frame", frames, hits };
    return { image: null, via: "none", frames, hits };
  };
  const check = (file: string): Scan | null => {
    const img = decode(file);
    last = img;
    frames++;
    const corners = findPage(cv, img);
    if (!corners) {
      gate.miss();
      // No codes: still show where the sheet is, so the student can place it.
      const edges = findPaperEdges(cv, img);
      onHint(guidePage({ corners: edges, viaCodes: false }), edges);
      return null;
    }
    hits++;
    lastFound = { img, corners };
    const { decision, move } = gate.push(corners);
    if (decision === "capture") {
      onHint({ level: "done", text: "Got it ✓" }, corners);
      return { image: warpPage(img, corners), via: "codes", frames, hits };
    }
    onHint(guidePage({ corners, move }), corners);
    return null;
  };

  const testDir = process.env["DESK_SCAN_TEST_FRAMES"];
  if (testDir) {
    for (const f of readdirSync(testDir)
      .filter((n) => n.endsWith(".jpg"))
      .sort()) {
      const r = check(path.join(testDir, f));
      if (r) return r;
    }
    if (!last) throw new Error("no test frames");
    return fallback(last);
  }

  const dir = mkdtempSync(path.join(tmpdir(), "desk-tutor-"));
  try {
    return await new Promise<Scan>((resolve, reject) => {
      const child = spawn(BIN, [dir, String(waitSeconds), String(FRAME_INTERVAL)], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      let pending: string | null = null; // newest frame not yet checked
      let busy = false;
      let done = false;
      let err = "";
      onHint = (g, corners) => {
        const quad = corners ? corners.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join(";") : "";
        // The window may be off ($DESK_PREVIEW=0) or already gone: ignore write errors.
        if (child.stdin.writable) child.stdin.write(`${g.level}\t${quad}\t${g.text}\n`);
      };
      child.stdin.on("error", () => {});
      const finish = (r: Scan | Error) => {
        if (done) return;
        done = true;
        // Let "Got it" show for a moment before the preview window goes away.
        if (r instanceof Error) child.kill("SIGTERM");
        else setTimeout(() => child.kill("SIGTERM"), 700);
        if (r instanceof Error) reject(r);
        else resolve(r);
      };
      const pump = () => {
        if (busy || done || !pending) return;
        const file = pending;
        pending = null;
        busy = true;
        // Let the event loop read stdout between frames.
        setImmediate(() => {
          try {
            const r = check(file);
            if (r) finish(r);
          } catch (e) {
            finish(e instanceof Error ? e : new Error(String(e)));
          }
          busy = false;
          pump();
        });
      };
      let buf = "";
      child.stdout.on("data", (d: Buffer) => {
        buf += d.toString();
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const l of lines) if (l.trim()) pending = l.trim();
        pump();
      });
      child.stderr.on("data", (d: Buffer) => (err += d.toString()));
      child.on("error", (e) => finish(new Error(`can't start the camera helper: ${e.message}`)));
      child.on("exit", (code) => {
        if (done) return;
        // Check the frame still waiting, then give up with the last frame.
        const wait = (): void => {
          if (busy || pending) {
            setTimeout(() => (pump(), wait()), 20);
            return;
          }
          if (done) return;
          if (last) finish(fallback(last));
          else
            finish(
              new Error(err.replace(/^error: /, "").trim() || `camera helper exited (${code})`),
            );
        };
        wait();
      });
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const server = new McpServer(
  { name: "desk-tutor-camera", version: "0.1.0" },
  { instructions: INSTRUCTIONS },
);

server.registerTool(
  "scan_desk_page",
  {
    title: "Scan the desk page",
    description:
      "Take a picture of the paper the student holds up to (or has in front of) the Mac's camera and return it as an image. " +
      "On Whitelines paper the page is found by its four corner codes and returned flattened (A4, top-down); otherwise the sheet is cropped by its outline. " +
      "The whole camera frame (with the student's face and room) is never sent unless full_frame is true: set it only when the student explicitly asks for the whole camera picture. " +
      "Call it before answering anything about the student's page, notes or handwritten work.",
    inputSchema: {
      wait_seconds: z
        .number()
        .min(2)
        .max(20)
        .optional()
        .describe("How long to look for the page (default 8)."),
      full_frame: z
        .boolean()
        .optional()
        .describe(
          "Send the whole camera frame when no page is found. Only when the student explicitly asks for it.",
        ),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ wait_seconds, full_frame }) => {
    try {
      const secs = wait_seconds ?? 8;
      const r = await scan(secs, full_frame ?? false);
      const retry = "Ask the student to hold the page closer, all four corners in view, and still.";
      const note = {
        codes: `Whitelines page found by its corner codes and flattened to A4 (codes in ${r.hits} of ${r.frames} frames).`,
        edges: `Corner codes not found within ${secs} s (${r.frames} frames); this is the sheet cropped by its outline and flattened (may be cut or skewed). If it is hard to read: ${retry}`,
        frame: `No page found within ${secs} s; this is the whole camera frame, as the student asked.`,
        none: `No page found within ${secs} s (${r.frames} frames), so no picture was sent (the whole camera frame stays private). ${retry}`,
      }[r.via];
      return {
        content: [
          ...(r.image
            ? [{ type: "image" as const, data: encode(r.image), mimeType: "image/jpeg" }]
            : []),
          { type: "text" as const, text: note },
        ],
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const hint = /denied/.test(msg)
        ? " Allow Claude under System Settings > Privacy & Security > Camera, then restart Claude."
        : "";
      return {
        isError: true,
        content: [{ type: "text" as const, text: `Camera scan failed: ${msg}.${hint}` }],
      };
    }
  },
);

server.connect(new StdioServerTransport()).catch((e: unknown) => {
  console.error("desk-tutor-camera failed to start", e);
  process.exit(1);
});
