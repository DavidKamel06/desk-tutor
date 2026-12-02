import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { profileQuery } from "@/lib/courses";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageShell, pageHead } from "@/components/page-shell";
import { SETUPS } from "@/components/study/desk-panel";
import { deskSettingsQuery, saveDeskSettings } from "@/lib/desk-settings";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/settings")({
  component: Settings,
  head: pageHead("Settings", "Student background and tutor preferences."),
});

function Settings() {
  const { session } = useAuth();
  const qc = useQueryClient();
  const { data } = useQuery(profileQuery);
  const [program, setProgram] = useState("");
  const [university, setUniversity] = useState("");
  const [background, setBackground] = useState("");
  useEffect(() => {
    if (data) {
      setProgram(data.program);
      setUniversity(data.university);
      setBackground(data.background);
    }
  }, [data]);

  const save = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("signed out");
      const { error } = await supabase
        .from("student_profiles")
        .upsert({ user_id: session.user.id, program, university, background, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Saved");
      qc.invalidateQueries({ queryKey: ["profile"] });
    },
    onError: () => toast.error("Couldn't save. Try again."),
  });

  return (
    <PageShell title="Settings" intro="What the tutor knows about you.">
      <DeskSetup />
      <section className="space-y-4 rounded-xl border bg-paper p-6">
        <h2 className="text-xl font-semibold">Student background</h2>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="program">Program</Label>
            <Input id="program" value={program} onChange={(e) => setProgram(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="university">University</Label>
            <Input id="university" value={university} onChange={(e) => setUniversity(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="background">Background (courses done, strengths, gaps)</Label>
          <Textarea id="background" rows={8} value={background} onChange={(e) => setBackground(e.target.value)} />
        </div>
        <Button onClick={() => save.mutate()} disabled={save.isPending}>Save</Button>
      </section>
    </PageShell>
  );
}

function DeskSetup() {
  const qc = useQueryClient();
  const { data } = useQuery(deskSettingsQuery);
  const mode = data?.setup_mode ?? "tilted";
  const save = useMutation({
    mutationFn: saveDeskSettings,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["user_settings"] }),
    onError: () => toast.error("Couldn't save. Try again."),
  });
  return (
    <section className="mb-6 space-y-4 rounded-xl border bg-paper p-6">
      <h2 className="text-xl font-semibold">Desk camera setup</h2>
      <div className="grid grid-cols-3 gap-3">
        {SETUPS.map(({ id, title, desc, icon: Icon }) => (
          <button
            key={id}
            aria-pressed={mode === id}
            onClick={() => save.mutate({ setup_mode: id })}
            className={cn(
              "rounded-lg border bg-background p-4 text-left transition-colors hover:border-primary",
              mode === id && "border-primary ring-2 ring-primary/20",
            )}
          >
            <Icon className="mb-2 size-5 text-primary" />
            <div className="font-medium">{title}</div>
            <p className="mt-1 text-sm leading-snug text-muted-foreground">{desc}</p>
          </button>
        ))}
      </div>
    </section>
  );
}
