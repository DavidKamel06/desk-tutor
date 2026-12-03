// Builds bundle/ (what `mcpb pack` zips): the server as one CommonJS file
// (OpenCV and the shared detection code from ../src included), the camera
// helper compiled for Apple silicon and Intel, and the manifest.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "bundle");
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, "server"), { recursive: true });

await build({
  entryPoints: [path.join(here, "server/index.ts")],
  outfile: path.join(out, "server/index.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  alias: { "@": path.join(here, "../src") },
  logLevel: "warning",
});

const bin = path.join(out, "server/deskcam");
const src = path.join(here, "camera/deskcam.swift");
for (const arch of ["arm64", "x86_64"])
  execFileSync("swiftc", ["-O", "-target", `${arch}-apple-macos14`, src, "-o", `${bin}-${arch}`], {
    stdio: "inherit",
  });
execFileSync("lipo", ["-create", `${bin}-arm64`, `${bin}-x86_64`, "-output", bin]);
rmSync(`${bin}-arm64`);
rmSync(`${bin}-x86_64`);

copyFileSync(path.join(here, "manifest.json"), path.join(out, "manifest.json"));
console.log("built", out);
