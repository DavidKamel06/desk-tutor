import { createFileRoute } from "@tanstack/react-router";
import { COURSES } from "@/lib/study-data";
import { PageShell, pageHead } from "@/components/page-shell";

export const Route = createFileRoute("/_app/courses")({
  component: Courses,
  head: pageHead("Courses", "Your courses and current chapters."),
});

function Courses() {
  return (
    <PageShell title="Courses" intro="Active courses show up in the Study page's course selector.">
      <ul className="divide-y rounded-xl border bg-paper">
        {COURSES.map((c) => (
          <li key={c.id} className="flex items-center justify-between px-5 py-4">
            <div className="min-w-0">
              <div className="font-medium">{c.code} · {c.name}</div>
              <div className="text-sm text-muted-foreground">{c.chapter}</div>
            </div>
            <span className={c.active ? "rounded-full bg-accent px-3 py-1 text-sm text-accent-foreground" : "rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground"}>
              {c.active ? "Active" : "Finished"}
            </span>
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
