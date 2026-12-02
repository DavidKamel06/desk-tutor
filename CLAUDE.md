# Desk Tutor: notes for Claude Code

Personal study app for a Chalmers Datateknik student. Built mainly in Lovable,
synced to GitHub (`main`); Lovable edits this repo too:
- `git pull --rebase` before starting; small commits to `main`, push often.
- Keep the stack: Vite, React, TypeScript, Tailwind, shadcn/ui, Supabase.
- Don't move/rename Lovable-created files; add hooks in src/hooks/, components
  in src/components/, functions in supabase/functions/.
- Don't edit generated Supabase types by hand; use migrations for schema changes.
- No secrets in git. Composio + AI keys live in Supabase/Lovable Cloud secrets and
  are only used in Edge Functions.

Product rules:
- Courses: data comes from Canvas (via Composio) but the user can edit everything;
  a Canvas refresh must never overwrite fields listed in manually_edited_fields.
- Default is hints, not answers; respect answerMode.
- Tutor context = student background + course profile + literature excerpts
  (page match first, then full-text search), max ~5000 chars of excerpts.
- Camera = MacBook Air M3 built-in webcam via getUserMedia. There is NO Apple Desk
  View on this Mac; our "DIY Desk View" (WebGL perspective warp + optional mirror
  flip, OpenCV.js only for auto page detection) produces the top-down image.
  Always send the WARPED snapshot to the tutor, never the raw frame.
- Automatic requests: max 1 per 10s, respect the daily limit.
- Desk images are not stored unless "Save desk images" is on.
- Voice pauses recognition while speaking. Math = LaTeX/KaTeX; spoken text has none.

Commands: npm install · npm run dev · npm run build · npm run lint
