import { streamResponse, type ResponsesInputItem } from "@lovable.dev/ai-gateway";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { TutorInput, TutorReply } from "./tutor-types";

type Db = SupabaseClient<Database>;
type Schema = Record<string, unknown>;

const SYSTEM = `You are Desk Tutor, a patient study coach for a Chalmers Computer Engineering student. You see a top-down photo of their desk: a textbook and/or handwritten work. Use the course context and literature excerpts to match the course's notation, terminology and level, and say which page/section you're relying on. Respect the student's notes about how they want help.
- check: find the FIRST incorrect step and point to it; don't fix it unless answerMode is 'full'.
- hint: strength = hintLevel (1 guiding question, 2 name the rule/concept, 3 next step only); in 'solution_after_hints' mode give the full solution when asked again at level 3.
- explain: explain the passage/problem simply, with a tiny example; for algorithms, trace a small input step by step.
- ask: answer in tutor style. cards: 3–6 Q/A review cards from the page.
If unreadable, say what to fix. Math in LaTeX ($...$ inline, $$...$$ display), code in fenced blocks.
Reply in the requested language. spoken_text max 2 sentences, no LaTeX or code.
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
): Promise<T> {
  const stream = await streamResponse({
    model,
    instructions,
    input,
    text: { format: { type: "json_schema", name, schema, strict: true } },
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
    chunks.length
      ? "LITERATURE EXCERPTS\n" +
        chunks.map((c) => `[${c.course_materials?.title ?? "Material"}, p. ${c.page_number ?? "?"}]\n${c.content}`).join("\n\n")
      : "No literature excerpts available.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const task = `mode: ${input.mode}\nhintLevel: ${input.hintLevel}\nanswerMode: ${input.answerMode}\nlanguage: ${input.language === "sv" ? "Swedish" : "English"}${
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
  );
}
