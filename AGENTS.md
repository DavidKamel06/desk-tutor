<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Signed-in pages live under the pathless `src/routes/_app/` layout, which redirects to /login without a session; / redirects to /study. Why: single-user app, everything is private.
- Tutor messages render through `src/components/tutor-markdown.tsx` (react-markdown + KaTeX + highlight.js). Why: one place for math/code rendering.
- Course data is read and written from the browser with the Supabase client under owner-only RLS; first sign-in calls the `seed_my_account()` RPC (idempotent). Why: single user, no server logic needed yet.
- Material upload runs in the browser (`src/lib/material-upload.ts`): original PDF to private `materials` bucket at `<uid>/<course>/<material>.pdf`, pdfjs-dist text per page → `material_chunks` (≤2000 chars), page_offset auto-detected. Pure rules in `src/lib/materials.ts`, tested in `src/test/materials.test.ts`. Why: no server PDF parsing on the worker runtime.
- Tutor replies in the language of the student's latest message and looks up named exercise numbers in chunks first (`tutor.server.ts`). Why: user request; UI language is only the fallback.
- Desk capture lives in `src/hooks/useDeskCapture.ts`; setup mode, camera id and per-mode normalized corners (raw-camera coords) are in `user_settings`. Perspective warp and auto-detect are placeholders for Claude Code.
- Tutor AI runs in the `askTutor` server function (`src/lib/tutor.functions.ts` → `tutor.server.ts`), not a Supabase Edge Function: this stack uses TanStack server functions. Page read uses openai/gpt-5.4-mini, main answer openai/gpt-6-astra, both strict json_schema via streamResponse.
- Every tutor turn goes through `runTutorTurn` in `src/lib/study-session.ts` (one session per course per day, saves both messages, logs mistakes, saves cards). Why: Study and Mistake log share the same side effects.
- Spaced repetition and hint-level rules live in `src/lib/srs.ts`, tested in `src/test/srs.test.ts`. Why: pure, testable rules.
- Desk snapshots are never stored; `save_desk_images` is only persisted until storing is built. Why: privacy default.
- Canvas import is NOT built into the app. New courses are imported by the user asking Claude, which reads Canvas through its own connection and writes the courses through Lovable. Keep courses.manually_edited_fields: imports must still skip hand-edited fields.
- Course detail saves add each changed field name to `courses.manually_edited_fields` via `src/lib/course-edits.ts`. Why: imports need to know what the user touched.
- PDF drag-and-drop is handled once, app-wide, by `src/components/pdf-drop-zone.tsx` in the `_app` layout (course page's course, else the last Study course from localStorage, else first active). Why: the browser must never open a dropped file on any page.
- OpenCV.js loading (`src/lib/page-detect.ts`) resolves a `{ cv }` box, never the Module itself. Why: the Module is a thenable, and resolving with it loops forever and freezes the page.
- Stored desk corners go through `normalizeCorners`/`normalizeCornersByMode` (`src/lib/desk-settings.ts`); the camera UI sits inside `CameraErrorBoundary`. Why: bad data or a camera error must not crash Study.
- Whitelines paper and "Ta bort bakgrund" are device prefs in localStorage (`src/lib/local-prefs.ts`, both default on), NOT database columns: the `user_settings.whitelines`/`remove_background` columns from migration 0004 are unused. Why: no migrations without Lovable. `findWhitelinesInImage` in `src/lib/page-detect.ts` finds the 4 corner codes on a 1280 px frame (square, mostly-ink, much darker than the paper; grids like keyboard keys dropped; QRCodeDetector as a second try), falls back to page edges; marker choice and smoothing are pure in `src/lib/whitelines.ts`, all in pixel units. Tested on synthetic camera frames with OpenCV 4.10 in Node (`src/test/page-detect.test.ts`); keep "null rather than wrong corners". With Whitelines on, useDeskCapture does NOT follow the page live: it looks for the 4 codes every 0.5 s (never overlapping), waits until two detections in a row agree (`isSteady`: page held still, so sharp), then warps THAT frozen frame once into a still that is shown and sent to the tutor until "Ta ny bild" (`retake`). Works in every setup mode, including "Hold page up"; a photo is captured at once. "Check my work" calls `freshSnapshot()` first: a new still of the page as it is now (gives up after 6 s and uses the previous still, with a toast). Manual corners stay the live fallback. Background removal is in the desk-renderer shader, so snapshots get it too. Why: the user always writes in Whitelines notebooks.
- Literature full-text search goes through the `search_material_chunks` RPC (security invoker, owner RLS); askTutor tries page match first, then this RPC. Printed page = PDF page index − `course_materials.page_offset`.
