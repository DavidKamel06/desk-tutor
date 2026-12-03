/**
 * The tutor's model calls through Claude (Anthropic API) instead of Lovable's
 * AI gateway: used when ANTHROPIC_API_KEY is set on the server (e.g. in
 * .env.local when running locally). Server-only: the key never reaches the browser.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { ResponsesInputItem } from "@lovable.dev/ai-gateway";

const MODEL = "claude-opus-5-5";

/** Use Claude when a key is configured. */
export function claudeConfigured(): boolean {
  return Boolean(process.env["ANTHROPIC_API_KEY"]);
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  client ??= new Anthropic({ apiKey: process.env["ANTHROPIC_API_KEY"] });
  return client;
}

type Schema = Record<string, unknown>;

/**
 * Structured outputs take `anyOf` for nullable fields; the gateway schemas use
 * `type: ["integer", "null"]`. Rewrite those (recursively), leave the rest.
 */
export function toClaudeSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(toClaudeSchema);
  if (!s || typeof s !== "object") return s;
  const o = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, toClaudeSchema(v)])) as Schema;
  if (Array.isArray(o["type"])) {
    const { type, ...rest } = o;
    return {
      anyOf: (type as string[]).map((t) =>
        t === "null" ? { type: "null" } : { ...rest, type: t },
      ),
    };
  }
  return o;
}

/** "data:image/jpeg;base64,...." -> an image block. */
function imageBlock(url: string): Anthropic.ImageBlockParam | null {
  const m = /^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/.exec(url);
  if (!m) return null;
  return {
    type: "image",
    source: {
      type: "base64",
      media_type: m[1] as "image/jpeg" | "image/png" | "image/gif" | "image/webp",
      data: m[2]!,
    },
  };
}

/** Gateway-style input items -> Claude messages (text + base64 images). */
export function toClaudeMessages(input: ResponsesInputItem[]): Anthropic.MessageParam[] {
  return input.map((item) => {
    const { role, content } = item as {
      role: "user" | "assistant";
      content: string | { type: string; text?: string; image_url?: string }[];
    };
    if (typeof content === "string") return { role, content };
    const blocks: Anthropic.ContentBlockParam[] = [];
    // Images first, then the text that refers to them.
    for (const c of content)
      if (c.type === "input_image" && c.image_url) {
        const img = imageBlock(c.image_url);
        if (img) blocks.push(img);
      }
    for (const c of content)
      if (c.type === "input_text" && c.text) blocks.push({ type: "text", text: c.text });
    return { role, content: blocks };
  });
}

/** One structured-output call: returns the JSON object matching `schema`. */
export async function claudeJson<T>(
  instructions: string,
  input: ResponsesInputItem[],
  schema: Schema,
  effort: "low" | "high" = "low",
): Promise<T> {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: instructions,
    messages: toClaudeMessages(input),
    output_config: {
      effort,
      format: { type: "json_schema", schema: toClaudeSchema(schema) as Schema },
    },
    // On a safety decline, the API retries on a suitable fallback model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined to answer");
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return JSON.parse(text) as T;
}
