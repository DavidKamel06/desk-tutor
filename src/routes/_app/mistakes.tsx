import { createFileRoute } from "@tanstack/react-router";
import { EmptyNote, PageShell, pageHead } from "@/components/page-shell";

export const Route = createFileRoute("/_app/mistakes")({
  component: () => (
    <PageShell title="Mistake log" intro="Errors the tutor spots in your work, grouped by course.">
      <EmptyNote>No mistakes logged yet. Use “Check my work” on the Study page.</EmptyNote>
    </PageShell>
  ),
  head: pageHead("Mistake log", "Mistakes the tutor caught in your work."),
});
