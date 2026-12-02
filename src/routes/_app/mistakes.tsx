import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { CheckCircle2, Dumbbell, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { EmptyNote, PageShell, pageHead } from "@/components/page-shell";
import { askTutor } from "@/lib/tutor.functions";
import { runTutorTurn } from "@/lib/study-session";
import { deskSettingsQuery } from "@/lib/desk-settings";

export const Route = createFileRoute("/_app/mistakes")({
  component: Mistakes,
  head: pageHead("Mistake log", "Mistakes the tutor caught in your work."),
});

const mistakesQuery = {
  queryKey: ["mistakes"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("mistakes")
      .select("id, topic, description, resolved, created_at, course_id, courses(code, name)")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data;
  },
};

function Mistakes() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const ask = useServerFn(askTutor);
  const { data: settings } = useQuery(deskSettingsQuery);
  const { data = [], isLoading } = useQuery(mistakesQuery);
  const [showResolved, setShowResolved] = useState(false);
  const [practicing, setPracticing] = useState<string | null>(null);

  const toggle = useMutation({
    mutationFn: async ({ id, resolved }: { id: string; resolved: boolean }) => {
      const { error } = await supabase.from("mistakes").update({ resolved }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["mistakes"] }),
  });

  async function practice(m: (typeof data)[number]) {
    setPracticing(m.id);
    const out = await runTutorTurn(
      ask,
      {
        image: null,
        mode: "ask",
        question: `Give me ONE new practice problem, similar to a mistake I made, so I can try it myself. Do not solve it. Topic: ${m.topic}. My mistake: ${m.description}`,
        hintLevel: 1,
        answerMode: "hints_only",
        language: settings?.default_language ?? "en",
        courseId: m.course_id,
        history: [],
      },
      `Practice this: ${m.topic}`,
    ).catch(() => ({ ok: false as const, error: "Couldn't save this conversation." }));
    setPracticing(null);
    if (!out.ok) {
      toast.error(out.error);
      return;
    }
    await qc.invalidateQueries({ queryKey: ["session-messages"] });
    navigate({ to: "/study", search: m.course_id ? { course: m.course_id } : {} });
  }

  const list = data.filter((m) => showResolved || !m.resolved);
  const groups = new Map<string, { title: string; topics: Map<string, typeof list> }>();
  for (const m of list) {
    const key = m.course_id ?? "none";
    const title = m.courses ? `${m.courses.code} · ${m.courses.name}` : "No course";
    const g = groups.get(key) ?? { title, topics: new Map() };
    const t = g.topics.get(m.topic) ?? [];
    t.push(m);
    g.topics.set(m.topic, t);
    groups.set(key, g);
  }

  return (
    <PageShell title="Mistake log" intro="Errors the tutor spotted with “Check my work”, grouped by course and topic.">
      <div className="mb-6 flex items-center gap-2">
        <Switch id="resolved" checked={showResolved} onCheckedChange={setShowResolved} />
        <Label htmlFor="resolved">Show resolved</Label>
      </div>
      {isLoading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : groups.size === 0 ? (
        <EmptyNote>No open mistakes. Use “Check my work” on the Study page.</EmptyNote>
      ) : (
        <div className="space-y-8">
          {[...groups.entries()].map(([key, g]) => (
            <section key={key}>
              <h2 className="mb-3 text-2xl font-semibold">{g.title}</h2>
              <div className="space-y-4">
                {[...g.topics.entries()]
                  .sort((a, b) => b[1].length - a[1].length)
                  .map(([topic, items]) => (
                    <div key={topic} className="rounded-xl border bg-paper">
                      <h3 className="border-b px-5 py-3 text-lg">
                        {topic} <span className="text-sm text-muted-foreground">· {items.length}</span>
                      </h3>
                      <ul className="divide-y">
                        {items.map((m) => (
                          <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-3">
                            <div className="min-w-0">
                              <p className={m.resolved ? "text-muted-foreground line-through" : ""}>{m.description}</p>
                              <p className="text-xs text-muted-foreground">{new Date(m.created_at).toLocaleDateString()}</p>
                            </div>
                            <div className="flex shrink-0 gap-2">
                              <Button size="sm" variant="outline" disabled={practicing !== null} onClick={() => practice(m)}>
                                {practicing === m.id ? <Loader2 className="size-4 animate-spin" /> : <Dumbbell className="size-4" />}
                                Practice this
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => toggle.mutate({ id: m.id, resolved: !m.resolved })}
                              >
                                {m.resolved ? <RotateCcw className="size-4" /> : <CheckCircle2 className="size-4" />}
                                {m.resolved ? "Reopen" : "Mark resolved"}
                              </Button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </PageShell>
  );
}
