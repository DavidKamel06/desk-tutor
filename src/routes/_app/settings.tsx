import { createFileRoute } from "@tanstack/react-router";
import { EmptyNote, PageShell, pageHead } from "@/components/page-shell";

export const Route = createFileRoute("/_app/settings")({
  component: () => (
    <PageShell title="Settings" intro="Camera, voice and tutor preferences.">
      <EmptyNote>Settings will live here.</EmptyNote>
    </PageShell>
  ),
  head: pageHead("Settings", "Camera, voice and tutor preferences."),
});
