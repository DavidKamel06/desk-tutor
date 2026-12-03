import { describe, expect, it } from "vitest";
import type { ResponsesInputItem } from "@lovable.dev/ai-gateway";
import { toClaudeMessages, toClaudeSchema } from "@/lib/claude-tutor.server";

describe("toClaudeSchema", () => {
  it("turns nullable type arrays into anyOf, at any depth", () => {
    expect(
      toClaudeSchema({
        type: "object",
        properties: {
          page: { type: ["integer", "null"] },
          list: { type: "array", items: { type: ["string", "null"] } },
        },
      }),
    ).toEqual({
      type: "object",
      properties: {
        page: { anyOf: [{ type: "integer" }, { type: "null" }] },
        list: { type: "array", items: { anyOf: [{ type: "string" }, { type: "null" }] } },
      },
    });
  });

  it("leaves enum, required and additionalProperties alone", () => {
    const s = {
      type: "object",
      additionalProperties: false,
      required: ["a"],
      properties: { a: { type: "string", enum: ["x"] } },
    };
    expect(toClaudeSchema(s)).toEqual(s);
  });
});

describe("toClaudeMessages", () => {
  it("sends the desk snapshot as a base64 image before its text", () => {
    const input = [
      {
        role: "user",
        content: [
          { type: "input_text", text: "Check this" },
          { type: "input_image", image_url: "data:image/jpeg;base64,QUJD", detail: "high" },
        ],
      },
      { role: "assistant", content: "Earlier answer" },
    ] as unknown as ResponsesInputItem[];
    expect(toClaudeMessages(input)).toEqual([
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "QUJD" } },
          { type: "text", text: "Check this" },
        ],
      },
      { role: "assistant", content: "Earlier answer" },
    ]);
  });
});
