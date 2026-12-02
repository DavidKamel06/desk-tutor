import { useEffect, useRef, useState } from "react";
import { SendHorizontal } from "lucide-react";
import type { ChatMessage } from "@/lib/study-data";
import { TutorMarkdown } from "@/components/tutor-markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function Conversation({ messages, onSend }: { messages: ChatMessage[]; onSend: (t: string) => void }) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    onSend(t);
    setText("");
  };

  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-paper shadow-sm">
      <header className="border-b px-5 py-3">
        <h2 className="text-lg font-medium">Tutor</h2>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((m) =>
          m.role === "tutor" ? (
            <article key={m.id} className="rounded-lg border-l-4 border-primary bg-background px-4 py-3">
              <TutorMarkdown text={m.text} />
            </article>
          ) : (
            <div key={m.id} className="ml-10 rounded-lg bg-accent px-4 py-2.5 text-accent-foreground">
              {m.text}
            </div>
          ),
        )}
        <div ref={end} />
      </div>
      <div className="flex gap-2 border-t p-3">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Ask about this page…  (use $x^2$ for math)"
          className="min-h-11 resize-none text-base"
          rows={1}
        />
        <Button onClick={send} size="icon" className="size-11 shrink-0" aria-label="Send">
          <SendHorizontal className="size-4" />
        </Button>
      </div>
    </section>
  );
}
