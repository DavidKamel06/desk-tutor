import Anthropic from "@anthropic-ai/sdk";
import { createServerFn } from "@tanstack/react-start";
import { GatewayError, PaymentRequiredError, RateLimitError } from "@lovable.dev/ai-gateway";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { tutorInputSchema, type TutorResult } from "./tutor-types";
import { runTutor } from "./tutor.server";

export const askTutor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => tutorInputSchema.parse(d))
  .handler(async ({ data, context }): Promise<TutorResult> => {
    if (!process.env["ANTHROPIC_API_KEY"] && !process.env["LOVABLE_API_KEY"])
      return { ok: false, error: "No AI key on the server: add ANTHROPIC_API_KEY to .env.local and restart npm run dev." };
    try {
      return { ok: true, reply: await runTutor(context.supabase, data) };
    } catch (e) {
      console.error("tutor failed", e);
      if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: "The Claude API key isn't valid. Check ANTHROPIC_API_KEY in .env.local." };
      if (e instanceof Anthropic.RateLimitError) return { ok: false, error: "The tutor is busy right now. Wait a moment and try again." };
      if (e instanceof Anthropic.APIError) return { ok: false, error: "The tutor couldn't answer this time. Try again." };
      if (e instanceof RateLimitError) return { ok: false, error: "The tutor is busy right now. Wait a moment and try again." };
      if (e instanceof PaymentRequiredError) return { ok: false, error: "AI credits have run out. Top up credits in your workspace, then try again." };
      if (e instanceof GatewayError) return { ok: false, error: "The tutor couldn't answer this time. Try again." };
      return { ok: false, error: "Something went wrong while asking the tutor." };
    }
  });
