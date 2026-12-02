/** Pure rules for course literature: kind guessing, page splitting, page-offset detection, exercise numbers, reply language. */
export type MaterialKind = "textbook" | "lecture" | "exercises" | "old_exam" | "other";

/** Guess the material kind from a file path (file and folder names). */
export function guessKind(path: string): MaterialKind {
  const p = path.toLowerCase();
  if (/tenta|exam/.test(p)) return "old_exam";
  if (/föreläsning|forelasning|lecture|(^|[^a-z0-9])f\d{1,2}([^0-9]|$)/.test(p)) return "lecture";
  if (/övning|ovning|exercise|uppgift/.test(p)) return "exercises";
  return "textbook";
}

/** Split one page's text into pieces of at most `max` characters, preferring whitespace boundaries. */
export function splitPage(text: string, max = 2000): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return [];
  const out: string[] = [];
  let rest = t;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Detect printed page offset (offset = PDF page index − printed number) from the
 * standalone numbers at the start/end of each page. Needs at least 3 agreeing pages; else 0.
 */
export function detectPageOffset(pages: string[]): number {
  const votes = new Map<number, number>();
  pages.forEach((text, i) => {
    const t = text.trim();
    const cands = new Set<number>();
    const head = t.match(/^(\d{1,4})\s/);
    const tail = t.match(/\s(\d{1,4})$/);
    if (head) cands.add(Number(head[1]));
    if (tail) cands.add(Number(tail[1]));
    for (const n of cands) {
      const off = i + 1 - n;
      if (off >= 0) votes.set(off, (votes.get(off) ?? 0) + 1);
    }
  });
  let best = 0;
  let count = 0;
  for (const [off, c] of votes) if (c > count) [best, count] = [off, c];
  return count >= 3 ? best : 0;
}

/** True when a PDF has almost no extractable text (likely a scan). */
export function isScanned(pages: string[]): boolean {
  const chars = pages.reduce((s, p) => s + p.trim().length, 0);
  return chars < Math.max(50, pages.length * 20);
}

/** Exercise number named in a question, e.g. "20.5", "uppgift 3.12", "20.5b" → "20.5" (letter dropped). */
export function exerciseNumber(question: string | undefined): string | null {
  if (!question) return null;
  const m = question.match(/(?<![\d.])(\d{1,3}\.\d{1,3})[a-z]?(?![\d.]\d)/i);
  return m ? m[1]! : null;
}

/** Whether a chunk states the given exercise (number near Exercise/Problem/Uppgift/Övning, or as a heading). */
export function chunkHasExercise(content: string, num: string): boolean {
  const n = num.replace(".", "\\.");
  return new RegExp(`(exercise|problem|uppgift|övning|övningsuppgift|ex\\.?)\\s*${n}(?![\\d])|(^|\\s)${n}[a-z]?[.)]?\\s+[A-ZÅÄÖ]`, "i").test(content);
}

const SV = /[åäö]|\b(och|är|jag|har|rätt|fråga|uppgift|hur|vad|varför|inte|det|på|med|kan|ska|min|mitt)\b/i;
/** Reply language: the language of the latest thing the student wrote, else the fallback. */
export function replyLanguage(latest: string | undefined, fallback: "en" | "sv"): "en" | "sv" {
  const t = latest?.trim();
  if (!t) return fallback;
  return SV.test(t) ? "sv" : /[a-z]{3,}/i.test(t) ? "en" : fallback;
}

const ANSWER_SECTION = /answers?\s+to|answers?\b|solutions?\b|svar\b|facit|lösning(ar)?\b|lösningsförslag/i;
/** Whether a chunk looks like an answer key entry for the exercise (answers section, or a solution in exercise/exam material). */
export function isAnswerKeyChunk(content: string, num: string, kind: string): boolean {
  const n = num.replace(".", "\\.");
  if (!new RegExp(`(^|[^\\d.])${n}(?![\\d]|\\.\\d)`).test(content)) return false;
  if (!ANSWER_SECTION.test(content)) return false;
  // In a textbook, require the answer heading; in exercise/exam material a solution word is enough.
  return kind === "exercises" || kind === "old_exam" || /answers?\s+to|facit|\bsvar\b|answers\b/i.test(content);
}
