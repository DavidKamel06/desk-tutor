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
- Canvas import/refresh and material upload are placeholders. Why: to be implemented later by the user (Claude Code).
- Desk capture lives in `src/hooks/useDeskCapture.ts`; setup mode, camera id and per-mode normalized corners (raw-camera coords) are in `user_settings`. Perspective warp and auto-detect are placeholders for Claude Code.
- Tutor AI runs in the `askTutor` server function (`src/lib/tutor.functions.ts` → `tutor.server.ts`), not a Supabase Edge Function: this stack uses TanStack server functions. Page read uses openai/gpt-5.4-mini, main answer openai/gpt-6-astra, both strict json_schema via streamResponse.
- Every tutor turn goes through `runTutorTurn` in `src/lib/study-session.ts` (one session per course per day, saves both messages, logs mistakes, saves cards). Why: Study and Mistake log share the same side effects.
- Spaced repetition and hint-level rules live in `src/lib/srs.ts`, tested in `src/test/srs.test.ts`. Why: pure, testable rules.
- Desk snapshots are never stored; `save_desk_images` is only persisted until storing is built. Why: privacy default.
- Canvas import/refresh will run in a TanStack server function (`src/lib/canvas.functions.ts`) using the `COMPOSIO_API_KEY` and `COMPOSIO_USER_ID` secrets (not yet added; set in Project Settings → Secrets), never from the browser, and must skip fields listed in `courses.manually_edited_fields`. Why: keys stay server-side and manual edits win.
- Course detail saves add each changed field name to `courses.manually_edited_fields` via `src/lib/course-edits.ts`. Why: Canvas refresh needs to know what the user touched.
- Literature full-text search goes through the `search_material_chunks` RPC (security invoker, owner RLS); askTutor tries page match first, then this RPC. Printed page = PDF page index − `course_materials.page_offset`.
