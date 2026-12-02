import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CalendarClock, FileText, RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageShell, EmptyNote, pageHead } from "@/components/page-shell";
import { coursesQuery, daysUntil, type CourseStatus } from "@/lib/courses";

export const Route = createFileRoute("/_app/courses/")({
  component: Courses,
  head: pageHead("Courses", "Your courses, exams and literature."),
});

function Courses() {
  const [tab, setTab] = useState<CourseStatus>("active");
  const { data = [], isLoading } = useQuery(coursesQuery);
  const list = data.filter((c) => c.status === tab);

  return (
    <PageShell title="Courses" intro="Active courses show up in the Study page's course selector.">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as CourseStatus)}>
          <TabsList>
            <TabsTrigger value="active">Active</TabsTrigger>
            <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
            <TabsTrigger value="archived">Archived</TabsTrigger>
          </TabsList>
        </Tabs>
        <p className="text-sm text-muted-foreground">
          New courses are imported by asking Claude: 'import my new courses'.
        </p>
      </div>
      {isLoading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : list.length === 0 ? (
        <EmptyNote>No {tab} courses.</EmptyNote>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          {list.map((c) => {
            const days = daysUntil(c.exam_date);
            return (
              <div key={c.id} className="flex flex-col rounded-xl border bg-paper p-5 transition-colors hover:border-primary">
              <Link to="/courses/$courseId" params={{ courseId: c.id }} className="block">
                <div className="text-sm text-muted-foreground">{c.code} · {c.term}</div>
                <div className="mt-1 font-serif text-xl">{c.name}</div>
                <div className="mt-4 space-y-1.5 text-sm text-ink-soft">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="size-4 text-primary" />
                    {days === null ? "No exam date" : days >= 0 ? `Exam in ${days} days` : `Exam was ${-days} days ago`}
                  </div>
                  <div className="flex items-center gap-2">
                    <FileText className="size-4 text-primary" />
                    {c.material_count} {c.material_count === 1 ? "material" : "materials"}
                  </div>
                  <div className="flex items-center gap-2">
                    <RefreshCw className="size-4 text-primary" />
                    {c.last_synced_at ? `Synced ${new Date(c.last_synced_at).toLocaleDateString()}` : "Never synced from Canvas"}
                  </div>
                </div>
              </Link>
              <Button asChild className="mt-4 self-start">
                <Link to="/courses/$courseId" params={{ courseId: c.id }}>
                  <Upload className="size-4" /> Ladda upp kurslitteratur
                </Link>
              </Button>
              </div>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}
