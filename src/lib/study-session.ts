import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { ChatMessage } from "./study-data";
import type { TutorInput, TutorReply, TutorResult, TutorSource } from "./tutor-types";

export function todayISO(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function findSession(courseId: string | null) {
  let q = supabase.from("sessions").select("id").eq("session_date", todayISO());
  q = courseId ? q.eq("course_id", courseId) : q.is("course_id", null);
  const { data, error } = await q.limit(1).maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

/** One session per course per day. */
export async function getOrCreateSession(courseId: string | null): Promise<string> {
  const found = await findSession(courseId);
  if (found) return found;
  const { data, error } = await supabase
    .from("sessions")
    .insert({ course_id: courseId, session_date: todayISO() })
    .select("id")
    .single();
  if (error) {
    const again = await findSession(courseId);
    if (again) return again;
    throw error;
  }
  return data.id;
}

export const sessionMessagesQuery = (courseId: string | null) =>
  queryOptions({
    queryKey: ["session-messages", courseId, todayISO()],
    queryFn: async (): Promise<ChatMessage[]> => {
      const id = await findSession(courseId);
      if (!id) return [];
      const { data, error } = await supabase
        .from("messages")
        .select("id, role, content, sources, status")
        .eq("session_id", id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data.map((m) => ({
        id: m.id,
        role: m.role as ChatMessage["role"],
        text: m.content,
        sources: (m.sources as unknown as TutorSource[]) ?? [],
        error: m.status === "error",
      }));
    },
  });

export function replyText(r: TutorReply): string {
  return (
    r.detail_markdown +
    (r.cards.length ? "\n\n" + r.cards.map((c, i) => `**${i + 1}. ${c.front}**\n\n${c.back}`).join("\n\n") : "")
  );
}

export type TurnOutcome =
  | { ok: true; reply: TutorReply; mistakeLogged: boolean; cardsAdded: number }
  | { ok: false; error: string };

/**
 * One tutor turn: saves my message, asks the tutor, saves its reply, and applies side effects
 * (mistake_found → mistakes, cards → review_cards due today).
 */
export async function runTutorTurn(
  ask: (args: { data: TutorInput }) => Promise<TutorResult>,
  input: TutorInput,
  displayQuestion?: string,
): Promise<TurnOutcome> {
  const sessionId = await getOrCreateSession(input.courseId);
  const mine = displayQuestion ?? input.question;
  if (mine) await supabase.from("messages").insert({ session_id: sessionId, role: "me", content: mine });

  let res: TutorResult;
  try {
    res = await ask({ data: input });
  } catch {
    res = { ok: false, error: "Couldn't reach the tutor. Check your connection and try again." };
  }

  if (!res.ok) {
    await supabase.from("messages").insert({ session_id: sessionId, role: "tutor", content: res.error, status: "error" });
    return res;
  }
  const r = res.reply;
  await supabase.from("messages").insert({
    session_id: sessionId,
    role: "tutor",
    content: replyText(r),
    status: r.status,
    topic: r.topic || null,
    sources: r.sources as unknown as NonNullable<Json>,
  });

  let mistakeLogged = false;
  if (r.status === "mistake_found") {
    const { error } = await supabase
      .from("mistakes")
      .insert({ course_id: input.courseId, topic: r.topic || "General", description: r.spoken_text });
    mistakeLogged = !error;
  }
  let cardsAdded = 0;
  if (input.mode === "cards" && r.cards.length) {
    const { error } = await supabase.from("review_cards").insert(
      r.cards.map((c) => ({ course_id: input.courseId, front: c.front, back: c.back, due_at: new Date().toISOString() })),
    );
    if (!error) cardsAdded = r.cards.length;
  }
  return { ok: true, reply: r, mistakeLogged, cardsAdded };
}
