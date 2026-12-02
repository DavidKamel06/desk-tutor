export type Grade = "again" | "hard" | "good" | "easy";
export type CardState = { interval_days: number; ease: number };

/** SM-2 style scheduling. Returns the new interval (days), ease and next due time. */
export function schedule(card: CardState, grade: Grade, now = new Date()): CardState & { due_at: Date } {
  let { interval_days: iv, ease } = card;
  if (grade === "again") {
    ease = Math.max(1.3, ease - 0.2);
    return { interval_days: 0, ease, due_at: new Date(now.getTime() + 10 * 60_000) };
  }
  if (grade === "hard") {
    ease = Math.max(1.3, ease - 0.15);
    iv = Math.max(1, Math.round(iv * 1.2));
  } else if (grade === "good") {
    iv = iv < 1 ? 1 : iv < 3 ? 3 : Math.round(iv * ease);
  } else {
    ease = ease + 0.15;
    iv = iv < 1 ? 4 : Math.round(iv * ease * 1.3);
  }
  return { interval_days: iv, ease, due_at: new Date(now.getTime() + iv * 86_400_000) };
}

/** Hint level to use after a tutor turn. */
export function nextHintLevel(current: number, kind: string, status: string | null): number {
  if (kind === "check" && status === "correct") return 1;
  if (kind === "hint") return Math.min(3, current + 1);
  return current;
}
