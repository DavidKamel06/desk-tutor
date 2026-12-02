import { describe, expect, it } from "vitest";
import { nextHintLevel, schedule } from "@/lib/srs";

const now = new Date("2026-12-02T12:00:00Z");

describe("spaced repetition", () => {
  it("Again resets the interval and lowers ease", () => {
    const r = schedule({ interval_days: 10, ease: 2.5 }, "again", now);
    expect(r.interval_days).toBe(0);
    expect(r.ease).toBeCloseTo(2.3);
  });
  it("Good grows the interval by ease", () => {
    expect(schedule({ interval_days: 0, ease: 2.5 }, "good", now).interval_days).toBe(1);
    expect(schedule({ interval_days: 10, ease: 2.5 }, "good", now).interval_days).toBe(25);
  });
  it("Easy grows faster than Good", () => {
    const g = schedule({ interval_days: 10, ease: 2.5 }, "good", now).interval_days;
    const e = schedule({ interval_days: 10, ease: 2.5 }, "easy", now).interval_days;
    expect(e).toBeGreaterThan(g);
  });
  it("ease never drops below 1.3", () => {
    expect(schedule({ interval_days: 1, ease: 1.35 }, "again", now).ease).toBe(1.3);
  });
});

describe("hint level", () => {
  it("Next hint raises 1→2→3 and stops at 3", () => {
    expect(nextHintLevel(1, "hint", "ok")).toBe(2);
    expect(nextHintLevel(2, "hint", "ok")).toBe(3);
    expect(nextHintLevel(3, "hint", "ok")).toBe(3);
  });
  it("a correct check resets to 1", () => {
    expect(nextHintLevel(3, "check", "correct")).toBe(1);
    expect(nextHintLevel(3, "check", "mistake_found")).toBe(3);
  });
});
