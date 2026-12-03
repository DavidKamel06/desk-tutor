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
import { downscale, findPage, warpPage } from "@/lib/desk-scan";
import type { ImageLike } from "@/lib/page-detect";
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

type Scan = { image: ImageLike; found: boolean; frames: number };

/**
 * Frames come from the camera (or a test folder) one by one; the newest is
 * checked for the page. Capture when two detections in a row agree (held
 * still) or after 3 detections (a hand always moves a little).
 */
async function scan(waitSeconds: number): Promise<Scan> {
  const { cv } = await loadCV();
  const gate = createCaptureGate({ maxWaits: 3 });
  let last: ImageLike | null = null;
  let frames = 0;
  const check = (file: string): Scan | null => {
    const img = decode(file);
    last = img;
    frames++;
    const corners = findPage(cv, img);
    if (!corners) {
      gate.miss();
      return null;
    }
    return gate.push(corners).decision === "capture"
      ? { image: warpPage(img, corners), found: true, frames }
      : null;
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
    return { image: downscale(last, 1600), found: false, frames };
  }

  const dir = mkdtempSync(path.join(tmpdir(), "desk-tutor-"));
  try {
    return await new Promise<Scan>((resolve, reject) => {
      const child = spawn(BIN, [dir, String(waitSeconds), String(FRAME_INTERVAL)], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let pending: string | null = null; // newest frame not yet checked
      let busy = false;
      let done = false;
      let err = "";
      const finish = (r: Scan | Error) => {
        if (done) return;
        done = true;
        child.kill("SIGTERM");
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
          if (last) finish({ image: downscale(last, 1600), found: false, frames });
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
      "On Whitelines paper the page is found by its four corner codes and returned flattened (A4, top-down); otherwise the plain camera frame. " +
      "Call it before answering anything about the student's page, notes or handwritten work.",
    inputSchema: {
      wait_seconds: z
        .number()
        .min(2)
        .max(20)
        .optional()
        .describe("How long to look for the page (default 8)."),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ wait_seconds }) => {
    try {
      const r = await scan(wait_seconds ?? 8);
      const note = r.found
        ? "Whitelines page found by its corner codes and flattened to A4."
        : `Corner codes not found within ${wait_seconds ?? 8} s (${r.frames} frames), so this is the whole camera frame. If the page is hard to read, ask the student to hold it closer, all four corners in view, and still.`;
      return {
        content: [
          { type: "image" as const, data: encode(r.image), mimeType: "image/jpeg" },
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
