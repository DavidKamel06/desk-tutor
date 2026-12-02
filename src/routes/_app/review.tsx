import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyNote, PageShell, pageHead } from "@/components/page-shell";
import { TutorMarkdown } from "@/components/tutor-markdown";
import { coursesQuery } from "@/lib/courses";
import { schedule, type Grade } from "@/lib/srs";

export const Route = createFileRoute("/_app/review")({
  component: Review,
  head: pageHead("Review", "Spaced-repetition review of your cards."),
});

const GRADES: { g: Grade; label: string }[] = [
  { g: "again", label: "Again" },
  { g: "hard", label: "Hard" },
  { g: "good", label: "Good" },
  { g: "easy", label: "Easy" },
];

function Review() {
  const qc = useQueryClient();
  const [course, setCourse] = useState("all");
  const [shown, setShown] = useState(false);
  const { data: courses = [] } = useQuery(coursesQuery);
  const { data: cards = [], isLoading } = useQuery({
    queryKey: ["review-cards", course],
    queryFn: async () => {
      let q = supabase
        .from("review_cards")
        .select("id, front, back, interval_days, ease, course_id")
        .lte("due_at", new Date().toISOString())
        .order("due_at", { ascending: true })
        .limit(200);
      if (course !== "all") q = q.eq("course_id", course);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
  });
  const card = cards[0];

  const grade = useMutation({
    mutationFn: async (g: Grade) => {
      if (!card) return;
      const next = schedule({ interval_days: Number(card.interval_days), ease: Number(card.ease) }, g);
      const { error } = await supabase
        .from("review_cards")
        .update({ interval_days: next.interval_days, ease: next.ease, due_at: next.due_at.toISOString() })
        .eq("id", card.id);
      if (error) throw error;
    },
    onSuccess: () => {
      setShown(false);
      qc.invalidateQueries({ queryKey: ["review-cards"] });
    },
  });

  return (
    <PageShell title="Review" intro="Cards due now, scheduled with spaced repetition.">
      <div className="mb-6 flex items-center justify-between">
        <Select value={course} onValueChange={(v) => { setCourse(v); setShown(false); }}>
          <SelectTrigger className="w-72" aria-label="Course filter"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All courses</SelectItem>
            {courses.map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.code} · {c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-muted-foreground">{cards.length} due</span>
      </div>
      {isLoading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : !card ? (
        <EmptyNote>Nothing due. Make cards with “Make review cards” on the Study page.</EmptyNote>
      ) : (
        <div className="rounded-xl border bg-paper p-8 shadow-sm">
          <TutorMarkdown text={card.front} />
          {shown ? (
            <>
              <div className="my-6 border-t" />
              <TutorMarkdown text={card.back} />
              <div className="mt-8 grid grid-cols-4 gap-3">
                {GRADES.map(({ g, label }) => (
                  <Button key={g} size="lg" variant={g === "good" ? "default" : "outline"} disabled={grade.isPending} onClick={() => grade.mutate(g)}>
                    {label}
                  </Button>
                ))}
              </div>
            </>
          ) : (
            <Button size="lg" className="mt-8 w-full" onClick={() => setShown(true)}>Show answer</Button>
          )}
        </div>
      )}
    </PageShell>
  );
}
