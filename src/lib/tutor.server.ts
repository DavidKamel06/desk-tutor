import { streamResponse, type ResponsesInputItem } from "@lovable.dev/ai-gateway";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { TutorInput, TutorReply } from "./tutor-types";
import { claudeConfigured, claudeJson } from "./claude-tutor.server";
import { chunkHasExercise, exerciseNumber, isAnswerKeyChunk, replyLanguage } from "./materials";

type Db = SupabaseClient<Database>;
type Schema = Record<string, unknown>;

const SYSTEM = `You are Desk Tutor, a patient study coach inside the Desk Tutor app, for a Chalmers Computer Engineering student. You see a top-down photo of their desk: a textbook and/or handwritten work. Use the course context and literature excerpts to match the course's notation and level.
STYLE (strict):
- Be short: at most 3–4 sentences, or a few short bullets. No lists of things the student should send, no long caveats, never the phrase "preliminary assessment" (or "preliminär bedömning").
- Reply ONLY in the language given as "language" in the task, even if the course or excerpts are in another language.
- Read the image in whatever orientation it is (upside down, sideways or mirrored). Never ask the student to rotate, retake or reframe it. Only if it is truly unreadable, say so in ONE short sentence.
- If a step can be judged from what is visible, judge it. If part (e.g. a diagram) is missing, say in one line what you can confirm and still answer.
- You know this app. Never tell the student to look for features or settings. If the task says the course book is missing and it matters, use exactly the provided "missing book" sentence once.
- RIGHT/WRONG CHECK (mode check, or the student names an exercise): first solve the problem yourself silently (never show it), using EXERCISE TEXT and ANSWER KEY when given, else what is visible. Then compare with the student's handwritten result and steps. Reply in max 3–4 sentences: the first line is exactly one verdict ("✅ Rätt." / "❌ Inte rätt än." / "🟡 Nästan.", in English "✅ Correct." / "❌ Not right yet." / "🟡 Almost."), then point to the first wrong step if any, without the full solution unless answerMode is 'full'. If an ANSWER KEY was used, cite it briefly (e.g. "enligt facit s. A-12"). If there is neither exercise text nor answer key, say in one short clause that you judged without facit. Set status to correct or mistake_found accordingly.
MODES:
- check: find the FIRST incorrect step and point to it; don't fix it unless answerMode is 'full'. If all is correct, say so.
- hint: strength = hintLevel (1 guiding question, 2 name the rule/concept, 3 next step only); in 'solution_after_hints' mode give the full solution when asked again at level 3.
- explain: explain simply, with a tiny example; for algorithms, trace a small input.
- ask: answer in tutor style. cards: 3–6 Q/A review cards from the page.
Math in LaTeX ($...$ inline, $$...$$ display), code in fenced blocks.
spoken_text max 2 sentences, no LaTeX or code.
focus_region is the area of the image you are talking about, normalized 0–1, or null.
sources lists only literature excerpts you actually used. cards is empty unless mode is cards.`;

const READ_SCHEMA: Schema = {
  type: "object",
  additionalProperties: false,
  required: ["page_number", "chapter_or_section", "key_terms"],
  properties: {
    page_number: { type: ["integer", "null"] },
    chapter_or_section: { type: ["string", "null"] },
    key_terms: { type: "array", items: { type: "string" } },
  },
};

const REPLY_SCHEMA: Schema = {
  type: "object",
  additionalProperties: false,
  required: ["spoken_text", "detail_markdown", "status", "topic", "sources", "focus_region", "cards"],
  properties: {
    spoken_text: { type: "string" },
    detail_markdown: { type: "string" },
    status: { type: "string", enum: ["ok", "correct", "mistake_found", "unreadable", "needs_more"] },
    topic: { type: "string" },
    sources: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "page"],
        properties: { title: { type: "string" }, page: { type: ["integer", "null"] } },
      },
    },
    focus_region: {
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["x", "y", "w", "h"],
          properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } },
        },
        { type: "null" },
      ],
    },
    cards: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["front", "back"],
        properties: { front: { type: "string" }, back: { type: "string" } },
      },
    },
  },
};

async function jsonCall<T>(
  model: "openai/gpt-6-astra" | "openai/gpt-5.4-mini",
  instructions: string,
  input: ResponsesInputItem[],
  name: string,
  schema: Schema,
  effort?: "low" | "high",
): Promise<T> {
  // Claude when ANTHROPIC_API_KEY is set (e.g. running locally), else Lovable's gateway.
  if (claudeConfigured()) return claudeJson<T>(instructions, input, schema, effort);
  const stream = await streamResponse({
    model,
    instructions,
    input,
    text: { format: { type: "json_schema", name, schema, strict: true } },
    ...(effort ? { reasoning: { effort } } : {}),
  });
  let text = "";
  for await (const ev of stream) {
    if (ev.type === "response.output_text.delta") text += ev.delta;
  }
  return JSON.parse(text) as T;
}

function userContent(text: string, image: string | null): ResponsesInputItem {
  const content: ({ type: "input_text"; text: string } | { type: "input_image"; image_url: string; detail: "high" })[] = [
    { type: "input_text", text },
  ];
  if (image) content.push({ type: "input_image", image_url: image, detail: "high" });
  return { role: "user", content } as ResponsesInputItem;
}

type Chunk = { id: string; page_number: number | null; content: string; course_materials: { title: string } | null };

async function findChunks(db: Db, courseId: string, page: number | null, terms: string[]): Promise<Chunk[]> {
  const out: Chunk[] = [];
  const cols = "id, page_number, content, course_materials(title)";
  if (page !== null) {
    const { data } = await db
      .from("material_chunks")
      .select(cols)
      .eq("course_id", courseId)
      .gte("page_number", page - 1)
      .lte("page_number", page + 1)
      .limit(3);
    out.push(...((data ?? []) as unknown as Chunk[]));
  }
  const words = terms
    .flatMap((t) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u))
    .filter((w) => w.length > 2)
    .slice(0, 12);
  if (words.length && out.length < 6) {
    const { data } = await db.rpc("search_material_chunks", {
      p_course_id: courseId,
      p_query: words.join(" or "),
      p_limit: 6,
    });
    for (const r of data ?? []) {
      const id = `${r.material_id}:${r.page_number}:${r.content.slice(0, 40)}`;
      if (out.some((o) => o.id === id || (o.page_number === r.page_number && o.content === r.content))) continue;
      out.push({ id, page_number: r.page_number, content: r.content, course_materials: { title: r.title } });
    }
  }
  // Cap total excerpt size at ~5000 characters.
  const kept: Chunk[] = [];
  let used = 0;
  for (const c of out.slice(0, 6)) {
    const room = 5000 - used;
    if (room <= 200) break;
    const content = c.content.slice(0, room);
    kept.push({ ...c, content });
    used += content.length;
  }
  return kept;
}

type ExChunk = Chunk & { course_materials: { title: string; kind: string; page_offset: number } | null };

/** Problem statement and answer-key chunks for the exercise named in the question (e.g. "20.5"). */
async function findExercise(db: Db, courseId: string, num: string): Promise<{ problem: Chunk[]; answers: Chunk[] }> {
  const { data } = await db
    .from("material_chunks")
    .select("id, page_number, content, course_materials(title, kind, page_offset)")
    .eq("course_id", courseId)
    .ilike("content", `%${num}%`)
    .limit(80);
  const rows = (data ?? []) as unknown as ExChunk[];
  const around = (c: ExChunk, len: number): Chunk => {
    const at = Math.max(0, c.content.indexOf(num) - 80);
    const off = c.course_materials?.page_offset ?? 0;
    // Report the printed page number.
    return { ...c, page_number: c.page_number === null ? null : c.page_number - off, content: c.content.slice(at, at + len) };
  };
  const answers = rows.filter((c) => isAnswerKeyChunk(c.content, num, c.course_materials?.kind ?? ""));
  const problem = rows.filter((c) => !answers.includes(c) && chunkHasExercise(c.content, num));
  return { problem: problem.slice(0, 2).map((c) => around(c, 1500)), answers: answers.slice(0, 2).map((c) => around(c, 600)) };
}

export async function runTutor(db: Db, input: TutorInput): Promise<TutorReply> {
  const [{ data: profile }, { data: course }] = await Promise.all([
    db.from("student_profiles").select("background, program").maybeSingle(),
    input.courseId
      ? db
          .from("courses")
          .select("name, code, description, learning_outcomes, exam_info, current_chapter, my_notes")
          .eq("id", input.courseId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  // Step 1: cheap page read to steer the literature search.
  let seen: { page_number: number | null; chapter_or_section: string | null; key_terms: string[] } = {
    page_number: null,
    chapter_or_section: null,
    key_terms: [],
  };
  if (input.image) {
    try {
      seen = await jsonCall(
        "openai/gpt-5.4-mini",
        "Read the desk photo. Report the printed page number if visible, the chapter or section heading if visible, and up to 8 key technical terms on the page.",
        [userContent("What is visible on this page?", input.image)],
        "read_page",
        READ_SCHEMA,
      );
    } catch (e) {
      console.error("read_page failed", e);
    }
  }

  const latestMine = input.question ?? [...input.history].reverse().find((h) => h.role === "me")?.text;
  const lang = replyLanguage(latestMine, input.language);
  const exNum = exerciseNumber(input.question);
  const { problem: exercise, answers } = input.courseId && exNum ? await findExercise(db, input.courseId, exNum) : { problem: [], answers: [] };
  const isCheck = input.mode === "check" || exNum !== null;
  const { count: materialCount } = input.courseId
    ? await db.from("material_chunks").select("id", { count: "exact", head: true }).eq("course_id", input.courseId)
    : { count: 0 };
  const code = course?.code || (lang === "sv" ? "kurskod" : "course code");
  const missingBook =
    lang === "sv"
      ? `Jag har inte kursboken än – ladda upp den under Kurser → ${code} → Kurslitteratur.`
      : `I don't have the course book yet – upload it under Courses → ${code} → Course literature.`;

  const chunks = input.courseId
    ? await findChunks(db, input.courseId, seen.page_number, [...seen.key_terms, input.question ?? ""])
    : [];

  const context = [
    "COURSE CONTEXT",
    `Student: ${profile?.program ?? ""}\nBackground: ${profile?.background ?? ""}`,
    course
      ? `Course: ${course.code} ${course.name}\nCurrent chapter: ${course.current_chapter}\nDescription: ${course.description}\nLearning outcomes: ${course.learning_outcomes}\nExam info: ${course.exam_info}\nStudent's notes on how to help: ${course.my_notes}`
      : "No course selected.",
    seen.page_number !== null || seen.chapter_or_section
      ? `Visible page: ${seen.page_number ?? "?"} · ${seen.chapter_or_section ?? ""}`
      : "",
    exercise.length
      ? `EXERCISE TEXT (${exNum})\n` +
        exercise.map((c) => `[${c.course_materials?.title ?? "Material"}, p. ${c.page_number ?? "?"}]\n${c.content}`).join("\n\n")
      : exNum
        ? `Exercise ${exNum} text was not found in the uploaded literature.`
        : "",
    answers.length
      ? `ANSWER KEY (${exNum})\n` +
        answers.map((c) => `[${c.course_materials?.title ?? "Material"}, p. ${c.page_number ?? "?"}]\n${c.content}`).join("\n\n")
      : exNum
        ? "No answer key (facit) found for this exercise."
        : "",
    chunks.length
      ? "LITERATURE EXCERPTS\n" +
        chunks.map((c) => `[${c.course_materials?.title ?? "Material"}, p. ${c.page_number ?? "?"}]\n${c.content}`).join("\n\n")
      : "No literature excerpts available.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const task = `mode: ${input.mode}\nhintLevel: ${input.hintLevel}\nanswerMode: ${input.answerMode}\nlanguage: ${lang === "sv" ? "Swedish" : "English"}${
    input.courseId && !materialCount ? `\nCourse book missing. Missing book sentence: "${missingBook}"` : ""
  }${
    input.question ? `\nStudent asks: ${input.question}` : ""
  }${input.image ? "" : "\n(No desk photo was sent.)"}`;

  const history: ResponsesInputItem[] = input.history.map(
    (h) => ({ role: h.role === "me" ? "user" : "assistant", content: h.text }) as ResponsesInputItem,
  );

  return jsonCall(
    "openai/gpt-6-astra",
    SYSTEM,
    [userContent(context, null), ...history, userContent(`${task}\n\nReturn JSON.`, input.image)],
    "tutor_reply",
    REPLY_SCHEMA,
    isCheck ? "high" : "low",
  );
}
