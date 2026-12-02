import { z } from "zod";

export const tutorInputSchema = z.object({
  image: z.string().startsWith("data:image/").max(8_000_000).nullable(),
  mode: z.enum(["check", "hint", "explain", "ask", "cards"]),
  question: z.string().max(4000).optional(),
  hintLevel: z.number().int().min(1).max(3),
  answerMode: z.enum(["hints_only", "solution_after_hints", "full"]),
  language: z.enum(["en", "sv"]),
  courseId: z.string().uuid().nullable(),
  history: z
    .array(z.object({ role: z.enum(["tutor", "me"]), text: z.string().max(8000) }))
    .max(6),
});
export type TutorInput = z.infer<typeof tutorInputSchema>;

export type TutorSource = { title: string; page: number | null };
export type TutorReply = {
  spoken_text: string;
  detail_markdown: string;
  status: string;
  topic: string;
  sources: TutorSource[];
  focus_region: { x: number; y: number; w: number; h: number } | null;
  cards: { front: string; back: string }[];
};
export type TutorResult = { ok: true; reply: TutorReply } | { ok: false; error: string };
