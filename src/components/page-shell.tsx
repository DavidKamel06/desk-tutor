import type { ReactNode } from "react";

export function PageShell({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-4xl px-8 py-10">
      <h1 className="text-3xl font-semibold">{title}</h1>
      <p className="mt-1 text-lg text-muted-foreground">{intro}</p>
      <div className="mt-8">{children}</div>
    </main>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <div className="paper-grain rounded-xl border border-dashed bg-paper p-10 text-center text-muted-foreground">{children}</div>;
}

export const pageHead = (title: string, description: string) => () => ({
  meta: [
    { title: `${title} · Desk Tutor` },
    { name: "description", content: description },
    { property: "og:title", content: `${title} · Desk Tutor` },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ],
});
