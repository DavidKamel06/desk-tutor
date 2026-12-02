import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BookOpen, GraduationCap, Layers, LogOut, NotebookPen, Settings, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { PdfDropZone } from "@/components/pdf-drop-zone";

export const Route = createFileRoute("/_app")({
  component: AppLayout,
});

const NAV = [
  { to: "/study", label: "Study", icon: NotebookPen },
  { to: "/courses", label: "Courses", icon: GraduationCap },
  { to: "/mistakes", label: "Mistake log", icon: XCircle },
  { to: "/review", label: "Review", icon: Layers },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

function AppLayout() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const seeded = useRef(false);
  useEffect(() => {
    if (!session || seeded.current) return;
    seeded.current = true;
    // Fills in the profile and starter courses the first time only.
    supabase.rpc("seed_my_account").then(() => qc.invalidateQueries());
  }, [session, qc]);
  useEffect(() => {
    if (!loading && !session) navigate({ to: "/login" });
  }, [loading, session, navigate]);

  if (loading || !session) {
    return <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">Loading…</div>;
  }

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r bg-sidebar px-3 py-5">
        <div className="mb-8 flex items-center gap-2 px-2 text-primary">
          <BookOpen className="size-5" />
          <span className="font-serif text-xl font-semibold text-foreground">Desk Tutor</span>
        </div>
        <nav className="flex flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center gap-3 rounded-md px-3 py-2 text-[0.95rem] text-ink-soft transition-colors hover:bg-sidebar-accent"
              activeProps={{ className: "bg-accent font-medium !text-accent-foreground" }}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto border-t pt-4">
          <p className="truncate px-3 text-xs text-muted-foreground">{session.user.email}</p>
          <button
            onClick={() => supabase.auth.signOut()}
            className="mt-2 flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-ink-soft hover:bg-sidebar-accent"
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <Outlet />
      </div>
      <PdfDropZone />
    </div>
  );
}
