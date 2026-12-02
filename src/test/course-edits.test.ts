import { describe, expect, it } from "vitest";
import { mergeEditedFields } from "@/lib/course-edits";

describe("mergeEditedFields", () => {
  it("adds only changed fields and keeps earlier ones", () => {
    expect(mergeEditedFields({ name: "A", term: "x" }, { name: "B", term: "x" }, ["exam_info"]).sort()).toEqual(["exam_info", "name"]);
  });
  it("ignores id and bookkeeping columns", () => {
    expect(mergeEditedFields({ id: "1", manually_edited_fields: [] }, { id: "2", manually_edited_fields: ["z"] })).toEqual([]);
  });
});
