import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/study" });
  },
  head: () => ({
    meta: [
      { title: "Desk Tutor" },
      { name: "description", content: "Your personal desk-watching study helper." },
      { property: "og:title", content: "Desk Tutor" },
      { property: "og:description", content: "Your personal desk-watching study helper." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});
