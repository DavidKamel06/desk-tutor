# Desk Tutor camera (Claude desktop tool)

Study in the normal Claude chat: hold your page up to the Mac's camera and say
"kolla min sida" / "har jag rätt?" / "ge en ledtråd". Claude calls the tool
`scan_desk_page`, which takes a picture, finds the Whitelines page by its four
corner codes, flattens it to A4 and hands it to Claude. Claude then tutors from
it: hints, advice or the full answer, whichever you ask for.

## Install

1. `npm install && npm run pack` (needs Xcode command line tools for `swiftc`).
2. Double-click `desk-tutor-camera.mcpb` (or Claude > Settings > Extensions >
   Advanced settings > Install Extension…).
3. The first scan asks for camera access for Claude: allow it.

Use it in a normal chat. Local tools may not be available in Cowork mode.

## Live preview and coaching

While it looks, a small always-on-top window (top right) shows the camera
mirrored like a selfie, with the detected page outlined and a coloured bar with
an instruction: "Higher, to the left", "Closer", "Further back", "Keep still",
then "Got it ✓". Directions are from your point of view in the mirror. Turn the
window off with `DESK_PREVIEW=0`. The logic is `src/lib/page-guidance.ts`.

## How it works

- `camera/deskcam.swift`: grabs JPEG frames from the built-in camera (or the
  camera named in `$DESK_CAMERA`) for up to 8 s.
- `server/index.ts`: the MCP server. Checks the newest frame with the web app's
  detector (`src/lib/desk-scan.ts`, `src/lib/page-detect.ts`), captures when the
  page is held still, warps it to A4. Without codes it crops to the sheet by its
  outline; the whole camera frame (face, room) is only sent if you ask. Frames are
  deleted right after.
- Test without a camera: `DESK_SCAN_TEST_FRAMES=<dir with .jpg frames>`.
