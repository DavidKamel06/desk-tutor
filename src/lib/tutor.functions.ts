import { createServerFn } from "@tanstack/react-start";
import { GatewayError, PaymentRequiredError, RateLimitError } from "@lovable.dev/ai-gateway";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { tutorInputSchema, type TutorResult } from "./tutor-types";
import { runTutor } from "./tutor.server";

export const askTutor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => tutorInputSchema.parse(d))
  .handler(async ({ data, context }): Promise<TutorResult> => {
    try {
      return { ok: true, reply: await runTutor(context.supabase, data) };
    } catch (e) {
      console.error("tutor failed", e);
      if (e instanceof RateLimitError) return { ok: false, error: "The tutor is busy right now. Wait a moment and try again." };
      if (e instanceof PaymentRequiredError) return { ok: false, error: "AI credits have run out. Top up credits in your workspace, then try again." };
      if (e instanceof GatewayError) return { ok: false, error: "The tutor couldn't answer this time. Try again." };
      return { ok: false, error: "Something went wrong while asking the tutor." };
    }
  });
