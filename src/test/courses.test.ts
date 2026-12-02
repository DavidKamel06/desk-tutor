import { describe, expect, it } from "vitest";
import { daysUntil } from "@/lib/courses";

describe("exam countdown", () => {
  it("counts whole days to the exam", () => {
    expect(daysUntil("2027-01-12", new Date(2026, 11, 2))).toBe(41);
  });
  it("is null without a date", () => {
    expect(daysUntil(null)).toBeNull();
  });
});
