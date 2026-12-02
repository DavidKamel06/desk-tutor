# Desk Tutor: a personal study helper that sees your desk

**What it is:** A web app for studying at Chalmers. It sees your textbook and your handwritten work through a homemade "DIY Desk View" built on the MacBook Air M3's normal webcam (no iPhone, no Apple Desk View). It straightens the tilted camera image into a flat top-down page. It then checks your steps, gives graded hints, and knows your courses, from the Canvas information to the course literature you upload. You can talk to it, so your hands stay on the paper.

---

## 0. How the pieces fit

```
MacBook Air M3 webcam ──► getUserMedia (max resolution, 1080p)
     (desk gets into view via: tilted lid · clip-on mirror · holding the page up)
                                     │
                     DIY Desk View (WebGL):
                     flip (mirror mode) → perspective warp using 4 page corners
                     (auto-detected with OpenCV.js, or dragged by hand once)
                     → sharpen/contrast → flat "top-down" page
                                     │
                     <canvas> snapshot (JPEG, ~1280px)
                                     │  only on page change or when you ask
                                     ▼
        Edge Function "tutor" ──► AI vision model
           + course profile (from Canvas + your own edits)
           + matching pages from your course literature (full-text search)
           + your student background (courses already taken)
                                     │
   hint card (KaTeX math) + highlight box · voice reads it aloud
   DB: sessions, mistake log, review cards

Canvas (canvas.chalmers.se) ──► Composio ──► Edge Function "canvas-import"
                                              └─► courses table (you can edit everything)
Course literature: PDF or a whole folder ──► text extracted in browser (pdf.js)
                                              └─► material_chunks (page-numbered, searchable)
```

**Who builds what**

| Part | Tool |
|---|---|
| UI, pages, login, database, storage, tutor Edge Function, AI call, hosting | **Lovable** |
| DIY Desk View (perspective warp, page detection), change detection, voice loop, **Canvas import via Composio**, PDF/folder ingestion, fingertip pointing | **Claude Code** |

**Shared repo workflow**
1. In Lovable: **Connect GitHub**. Lovable syncs both ways with `main`.
2. `git clone` the repo and run Claude Code in that folder.
3. Use one tool at a time. Before you switch back to Lovable, run `git pull --rebase && git push` from Claude Code.
4. Put the `CLAUDE.md` from section 4 in the repo root.

---

## 1. My courses (seed data)

Fetched from Canvas on 2026-12-02. **Program:** Datateknik (Computer Engineering), Chalmers. Current period: **lp2 HT26**.

**Active courses**

| Code | Name | Canvas ID | Period | Notes |
|---|---|---|---|---|
| DAT038 / DIT183 | Data structures and algorithms | 41410 | lp2 HT26 | Main course |
| TIF085 | Fysik för ingenjörer | 41325 | lp2 HT26 | Physics, Swedish |

**Background (completed or earlier courses, so the tutor knows what I already know)**

| Code | Name | Period |
|---|---|---|
| TMV200 / TMV211 | Diskret matematik / Inledande diskret matematik | lp1 HT25 |
| TDA555 / DIT441 | Introduction to functional programming (Haskell) | lp1 HT25 |
| DAT044 / DIT013 | Introduktion till objektorienterad programmering | lp2 HT25 |
| EDA452 / DIT792 | Grundläggande datorteknik | lp2 HT25 |
| TMV216 / TMV206 | Linjär algebra | lp3 VT26 |
| EDA482 / DIT153 | Maskinorienterad programmering | lp3 VT26 |
| TMV170 / MVE045 | Matematisk analys | lp4 VT26 |
| EDA343 / DIT423 | Computer communication | lp4 VT26 |
| MVE055 / MSG810 | Mathematical statistics and discrete mathematics | lp1 HT26 |
| DAT290 / DIT214 | Datatekniskt projekt | lp1 HT26 |

---

## 2. Lovable prompts (paste one at a time)

> If the camera doesn't start inside Lovable's preview, test on the **published URL in Chrome**.

### Prompt 1: App shell + account
```
Build "Desk Tutor", a personal study helper for me, a Computer Engineering
(Datateknik) student at Chalmers. It watches my desk through a camera and helps
with problems from my textbooks and my handwritten work.

- Enable Lovable Cloud with email login (single user: me).
- Main "Study" page, desktop-first:
  - Left (≈60%): large video panel "Your desk" showing the flattened top-down
    page (the camera is the MacBook Air's built-in webcam; there is no Apple
    Desk View on this Mac, we build our own). Empty state: a setup guide with
    three setup choices: "Tilted lid", "Clip-on mirror", "Hold page up".
    Below: "Connect desk", "Check my work",
    "Next hint", "Explain this", "Make review cards".
  - Right (≈40%): conversation panel (tutor cards + my questions) and a text input.
  - Top bar: course selector (active courses only), current chapter chip,
    Voice on/off, language (English / Svenska), answer mode, hint level (1–3).
- Sidebar pages: "Study", "Courses", "Mistake log", "Review", "Settings".
- Render math in tutor messages with KaTeX ($...$ and $$...$$); render code
  blocks with syntax highlighting (my courses include programming).
- Calm, paper-like design, one accent color, large readable type.
Use placeholder handlers for now.
```

### Prompt 2: Courses: database, seed data, and an editable Courses page
```
Create the database with row-level security (owner only):

- student_profile: user_id, program, university, background (text), preferred_language
- courses: id, user_id, code, name, canvas_course_id (nullable), term, status
  ("active" | "upcoming" | "archived"), language ("sv"|"en"), description,
  syllabus_text, learning_outcomes, exam_info, exam_date (nullable),
  current_chapter, my_notes (how I want help, notation preferences, weak spots),
  last_synced_at, created_at
- course_materials: id, course_id, title, kind ("textbook"|"lecture"|"exercises"|
  "old_exam"|"other"), file_path (storage), page_count, status
  ("processing"|"ready"|"no_text"), created_at
- material_chunks: id, material_id, course_id, page_number, content, and a
  generated tsvector column for full-text search (simple config), with a GIN index
- sessions, messages (role, content, status, topic, created_at)
- mistakes (course_id, topic, description, created_at, resolved)
- review_cards (course_id, front, back, due_at, interval_days, ease)
Create a private storage bucket "materials".

Seed for my account (insert on first login if empty):
student_profile: program "Datateknik (Computer Engineering), Chalmers",
background: "Completed: TMV200/TMV211 discrete math, TDA555 functional
programming (Haskell), DAT044 object-oriented programming (Java), EDA452
computer engineering fundamentals, TMV216 linear algebra, EDA482 machine-oriented
programming (C/assembly), TMV170 calculus/analysis, EDA343 computer communication,
MVE055 mathematical statistics and discrete mathematics, DAT290 computer
engineering project."
courses (active, term "lp2 HT26"):
- DAT038 / DIT183 "Data structures and algorithms", canvas_course_id 41410, en
- TIF085 "Fysik för ingenjörer", canvas_course_id 41325, sv

"Courses" page:
- Tabs: Active / Upcoming / Archived. Course cards show code, name, term,
  exam date countdown, number of materials, last synced from Canvas.
- Course detail page where EVERY field is editable (inline edit + save),
  including my_notes and current_chapter.
- Buttons: "Import from Canvas" (on the list page) and "Refresh from Canvas"
  (on a course). Placeholders for now: Claude Code will implement them.
- "Course literature" section with a drop zone that accepts PDFs, multiple
  files, or a whole folder (input with webkitdirectory). Show each material
  with kind selector, page count and status. Placeholder upload handler for now.
- "Student background" editor in Settings (edit the student_profile text).
- Archiving a course hides it from the Study page course selector.
```

### Prompt 3: Webcam + setup modes + corner calibration (UI)
```
Wire up "Connect desk" with the MacBook's built-in webcam (there is no Apple
Desk View on this Mac; we build our own "DIY Desk View"):
- getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } } })
  with a camera picker; remember the chosen camera.
- Setup mode selector (saved in Settings):
  1. "Tilted lid": I tilt the screen forward so the camera sees the paper in
     front of the laptop at a steep angle.
  2. "Clip-on mirror": a small 45° mirror clipped over the webcam points it at the
     desk; the image must be flipped vertically.
  3. "Hold page up": no warp, I just hold the book/paper up to the camera.
- Calibration screen ("Calibrate desk"): show the raw camera image with 4
  draggable corner handles; I drag them onto the corners of my paper/book area.
  Save corners (normalized 0–1) per mode in the database (settings table).
  Buttons: "Auto-detect page" (placeholder for Claude Code), "Reset", "Done".
- Video panel shows the processed output canvas (not the raw video), with a
  small raw-camera thumbnail in a corner.
- Logic lives in src/hooks/useDeskCapture.ts exposing
  { rawVideoRef, outputCanvasRef, start, stop, mode, setMode, corners,
    setCorners, snapshot(): Promise<string> }; for now the output canvas can just
  draw the raw frame (flipped in mirror mode). Claude Code will add the
  perspective warp.
- Fallback: "Upload a photo". Clear error if camera permission is denied.
```

### Prompt 4: The AI tutor with course context
```
Create an Edge Function "tutor" that calls Lovable AI with a vision-capable model.

Input: { image, mode: "check"|"hint"|"explain"|"ask"|"cards", question?,
         hintLevel, answerMode: "hints_only"|"solution_after_hints"|"full",
         language, courseId, history (last 6 turns) }

Context building (server side):
1. Load student_profile.background and the course row (name, code, description,
   learning_outcomes, exam_info, current_chapter, my_notes).
2. First a cheap model call (or the same call with a "read_page" step) that returns
   what's visible: { page_number?, chapter_or_section?, key_terms[] } from the image.
3. Fetch up to ~6 material_chunks for this course: exact page_number match first
   (±1 page), then full-text search on key_terms + question. Max ~5000 characters.
4. Build the main prompt with all of this as "COURSE CONTEXT".

System prompt:
"You are Desk Tutor, a patient study coach for a Chalmers Computer Engineering
student. You see a top-down photo of their desk: a textbook and/or handwritten
work. Use the course context and literature excerpts to match the course's
notation, terminology and level, and say which page/section you're relying on.
Respect the student's notes about how they want help.
- check: find the FIRST incorrect step and point to it; don't fix it unless
  answerMode is 'full'.
- hint: strength = hintLevel (1 guiding question, 2 name the rule/concept,
  3 next step only); in 'solution_after_hints' mode give the full solution when
  asked again at level 3.
- explain: explain the passage/problem simply, with a tiny example; for
  algorithms, trace a small input step by step.
- ask: answer in tutor style. cards: 3–6 Q/A review cards from the page.
If unreadable, say what to fix. Math in LaTeX, code in fenced blocks.
Reply in the requested language. spoken_text max 2 sentences, no LaTeX or code."

Return ONLY JSON:
{ spoken_text, detail_markdown, status, topic, sources: [{title, page}],
  focus_region: {x,y,w,h} | null, cards?: [{front, back}] }
Show sources under each tutor card ("📖 Textbook p. 214"). Handle 429/402 nicely.
```

### Prompt 5: History, mistake log, review
```
Wire everything together:
- Buttons call "tutor" with snapshot() + selected course + settings. One session
  per course per day; save all messages.
- "Next hint" raises hintLevel 1→2→3; reset when a check returns "correct".
- status "mistake_found" → insert into mistakes (topic + short description).
- focus_region → animated highlight over the video for 6s.
- "Make review cards" saves cards (due today).
- Mistake log page: grouped by course → topic, mark resolved, "Practice this"
  asks the tutor for a similar new problem.
- Review page: SM-2 style spaced repetition (Again/Hard/Good/Easy) with KaTeX.
- Study page: if a course has an exam_date within 21 days, show a small
  "Exam in N days: review your top mistake topics" banner.
- Settings: language, answer mode, voice, "Save desk images" (default OFF).
```

---

## 3. Claude Code prompt

Run this in the cloned repo **after Lovable prompts 1–5 are synced**:

```
Read CLAUDE.md, then explore the codebase (src/hooks/useDeskCapture.ts, Study and
Courses pages, supabase/functions/*, the DB types). This is a Lovable app (Vite +
React + TS + Tailwind + shadcn + Supabase). Keep its structure.

Implement, one small commit each, pushing to main after each:

1. Canvas import via Composio (Edge Function "canvas-import"):
   - Use the Composio TypeScript SDK (@composio/core; check current docs for the
     exact API) with COMPOSIO_API_KEY and COMPOSIO_USER_ID stored as Supabase
     secrets. My Canvas account (canvas.chalmers.se) is already connected in Composio.
   - Actions:
     a) "list": CANVAS_LIST_COURSES (enrollment_state active, include term,
        per_page 100, paginate). Filter out exam shells (names containing
        "tentamen"), program pages (e.g. "programsidor") and non-course spaces.
        Return code, name, canvas id, term name/dates.
     b) "import"/"refresh" for one canvas_course_id: CANVAS_GET_SINGLE_COURSE with
        include ["syllabus_body","term","public_description"]; also fetch course
        front page / modules / pages if Composio has tools for them (search the
        Composio toolkit; skip gracefully if not). Convert HTML to plain text.
     c) Use the AI (Lovable AI gateway, same as the tutor function) to summarise
        into: description, learning_outcomes, exam_info (incl. exam date if found),
        literature list (title/author/edition), language.
   - Upsert into courses (match on canvas_course_id). NEVER overwrite fields I've
     edited manually: keep a `manually_edited_fields text[]` column (add a
     migration) and skip those on refresh. Set last_synced_at.
   - UI: "Import from Canvas" opens a dialog listing Canvas courses with checkboxes
     (already-imported ones marked), status selector (active/upcoming), and Import.
     "Refresh from Canvas" on a course re-runs (b)+(c). Show the suggested
     literature list on the course page as a checklist ("upload this").
   - Require a logged-in user; never expose the Composio key to the client.

2. Course literature ingestion (PDF or folder):
   - Drop zone / file input with multiple + webkitdirectory; accept .pdf only
     (skip other files with a note). Upload originals to the "materials" bucket.
   - Extract text in the browser with pdfjs-dist, page by page, in a Web Worker,
     with a progress bar (textbooks can be 500+ pages). Insert material_chunks per
     page (split pages >2000 chars), with page_number.
   - Detect page-number offset (printed page numbers vs PDF index) if possible;
     store `page_offset` on course_materials (migration) and use it in lookups.
   - If a PDF has almost no extractable text, mark status "no_text" and tell me
     it's probably scanned (OCR is a later feature).
   - Guess `kind` from file/folder names (e.g. "tenta"/"exam" → old_exam,
     "lecture"/"föreläsning"/"F01" → lecture).

3. DIY Desk View (the core feature; the Mac has no Apple Desk View):
   - In useDeskCapture, render the processed view with WebGL (fragment shader)
     at ~15 fps: optional vertical/horizontal flip (mirror mode), then a
     perspective warp (homography) mapping the 4 calibrated corners to a
     rectangle (A4 aspect ratio by default, adjustable), then mild
     sharpening + contrast/brightness normalization for readability.
     Compute the 3x3 homography in TS (solve the 8x8 system), pass it as a uniform.
   - snapshot(): render the warped frame at full resolution to an offscreen
     canvas → JPEG (max 1600px long side, quality 0.85).
   - "Auto-detect page": load OpenCV.js lazily (only when pressed), grayscale →
     blur → Canny → findContours → largest 4-point approxPolyDP → order corners
     → fill the calibration handles. Fall back to manual if nothing is found.
   - "Lock" toggle: once calibrated, corners stay fixed (the paper moves less
     than the camera); optional "re-detect every 10s" toggle.
   - Lighting check: warn if the warped image is too dark or blurry
     (variance of Laplacian on a downscaled frame).
   - Cleanup on unmount, permission denial, wait for videoWidth > 0.
   - Unit-test the homography math (corners map correctly) with vitest.

4. Watch mode: useDeskChangeWatcher(videoRef) samples a 64x48 grayscale thumbnail
   each second, mean absolute difference, emits "settled" after change + ~1.5s
   stillness. "Watch me" toggle → auto "check" at most once per 10s; silent on
   "correct", speaks only on mistakes.

5. Voice: useVoice({ lang }) with SpeechRecognition/webkitSpeechRecognition +
   speechSynthesis; en-US / sv-SE (default per course language). Push-to-talk
   (hold Space) + optional wake word ("tutor"/"hjälp"). Intents: check / "stämmer
   det"; hint / "ledtråd" / "jag sitter fast"; explain / "förklara"; "gör kort" →
   cards; "byt kurs till <code>" → switch course; otherwise ask. Pause recognition
   while speaking. Live transcript. Fallback message if unsupported.

6. Point to ask (stretch): MediaPipe HandLandmarker via CDN at ~5 fps; still
   index fingertip for 1s → dot + pointed_at {x,y} sent to tutor.

7. Cost guard: requests-today counter + configurable daily limit (pauses watch mode).

After each feature: npm run build, npm run lint, fix, commit. Don't redesign the
UI. Finally write TESTING.md with a manual checklist.
```

---

## 4. `CLAUDE.md` (put this in the repo root)

```markdown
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
```

---

## 5. Each new semester

1. **Courses → Import from Canvas**, then tick the new courses (even obscure ones) and set them to Active.
2. Check the summary it generated (description, outcomes, exam date, literature list) and fix anything wrong. Your edits are kept on later refreshes.
3. Drop the course literature PDFs, or the whole course folder, into **Course literature**.
4. Archive last semester's courses. They stay searchable, and you can bring them back.
5. Add the finished courses to **Settings → Student background**.

## 6. First-time setup checklist

- [ ] Choose a setup mode:
  - **Tilted lid** (free): put the paper right in front of the laptop and tilt the screen forward until the camera preview shows it. The screen is harder to read this way, so lean on voice mode.
  - **Clip-on mirror** (best image): a small 45° webcam mirror clipped on top of the screen points the camera straight down at the desk. It's sold cheaply as a "laptop webcam mirror" or "document camera mirror".
  - **Hold page up** (quick questions): no setup needed.
- [ ] Connect desk → **Calibrate desk** → Auto-detect page (or drag the 4 corners) → Lock
- [ ] Good, even light (a desk lamp helps a lot with a 1080p camera)
- [ ] Add `COMPOSIO_API_KEY` and `COMPOSIO_USER_ID` as secrets, then run **Import from Canvas** once
- [ ] Upload the DAT038 and TIF085 literature
- [ ] Try one problem with a deliberate mistake and check that it's caught
