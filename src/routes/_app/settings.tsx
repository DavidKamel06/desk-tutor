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
import { useBoolPref } from "@/lib/local-prefs";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AnswerMode, Lang } from "@/lib/study-data";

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
      <TutorPrefs />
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
  // Saved on this device (localStorage), shared live with the Study page.
  const [whitelines, setWhitelines] = useBoolPref("whitelines");
  const [removeBackground, setRemoveBackground] = useBoolPref("removeBackground");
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
      <div className="flex items-center justify-between">
        <div>
          <Label htmlFor="whitelines">Whitelines paper</Label>
          <p className="text-sm text-muted-foreground">Finds the page by its four corner codes and follows it live, no calibration needed.</p>
        </div>
        <Switch id="whitelines" checked={whitelines} onCheckedChange={setWhitelines} />
      </div>
      <div className="flex items-center justify-between">
        <div>
          <Label htmlFor="remove-bg">Ta bort bakgrund</Label>
          <p className="text-sm text-muted-foreground">Turns the grey Whitelines paper and its lines white so only your ink remains.</p>
        </div>
        <Switch
          id="remove-bg"
          disabled={!whitelines}
          checked={removeBackground}
          onCheckedChange={setRemoveBackground}
        />
      </div>
    </section>
  );
}

function TutorPrefs() {
  const qc = useQueryClient();
  const { data } = useQuery(deskSettingsQuery);
  const save = useMutation({
    mutationFn: saveDeskSettings,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["user_settings"] }),
    onError: () => toast.error("Couldn't save. Try again."),
  });
  if (!data) return null;
  return (
    <section className="mb-6 space-y-5 rounded-xl border bg-paper p-6">
      <h2 className="text-xl font-semibold">Tutor</h2>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Default language</Label>
          <Select value={data.default_language} onValueChange={(v) => save.mutate({ default_language: v as Lang })}>
            <SelectTrigger aria-label="Default language"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="en">English</SelectItem>
              <SelectItem value="sv">Svenska</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Answer mode</Label>
          <Select value={data.answer_mode} onValueChange={(v) => save.mutate({ answer_mode: v as AnswerMode })}>
            <SelectTrigger aria-label="Answer mode"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="hints_only">Hints only</SelectItem>
              <SelectItem value="solution_after_hints">Solution after hints</SelectItem>
              <SelectItem value="full">Full solution</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex items-center justify-between">
        <div>
          <Label htmlFor="voice">Voice</Label>
          <p className="text-sm text-muted-foreground">Read tutor answers aloud (coming soon).</p>
        </div>
        <Switch id="voice" checked={data.voice_on} onCheckedChange={(v) => save.mutate({ voice_on: v })} />
      </div>
      <div className="flex items-center justify-between">
        <div>
          <Label htmlFor="save-images">Save desk images</Label>
          <p className="text-sm text-muted-foreground">When off, snapshots are sent to the tutor but never stored.</p>
        </div>
        <Switch id="save-images" checked={data.save_desk_images} onCheckedChange={(v) => save.mutate({ save_desk_images: v })} />
      </div>
    </section>
  );
}
