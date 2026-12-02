import { createFileRoute } from "@tanstack/react-router";
import { EmptyNote, PageShell, pageHead } from "@/components/page-shell";

export const Route = createFileRoute("/_app/review")({
  component: () => (
    <PageShell title="Review" intro="Review cards made from your pages, due today.">
      <EmptyNote>No cards yet. Press “Make review cards” while studying.</EmptyNote>
    </PageShell>
  ),
  head: pageHead("Review", "Review cards made from your pages."),
});
