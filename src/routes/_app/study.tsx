import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BookUp, CalendarClock } from "lucide-react";
import { daysUntil } from "@/lib/courses";
import { deskSettingsQuery } from "@/lib/desk-settings";
import { runTutorTurn, sessionMessagesQuery } from "@/lib/study-session";
import { nextHintLevel } from "@/lib/srs";
import type { FocusRegion } from "@/components/study/desk-panel";
import { Crop } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { askTutor } from "@/lib/tutor.functions";
import type { TutorInput } from "@/lib/tutor-types";
import { useDeskCapture } from "@/hooks/useDeskCapture";
import { CalibrateDialog } from "@/components/study/calibrate-dialog";
import { CameraErrorBoundary } from "@/components/camera-error-boundary";
import { CheckCheck, Lightbulb, Layers, MessageCircleQuestion, Mic, MicOff, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DeskPanel } from "@/components/study/desk-panel";
import { Switch } from "@/components/ui/switch";
import { Conversation } from "@/components/study/conversation";
import { useQuery } from "@tanstack/react-query";
import { coursesQuery } from "@/lib/courses";
import { STUDY_COURSE_KEY } from "@/components/pdf-drop-zone";
import { supabase } from "@/integrations/supabase/client";
import {
  WELCOME,
  newId,
  type AnswerMode,
  type ChatMessage,
  type Lang,
} from "@/lib/study-data";

export const Route = createFileRoute("/_app/study")({
  validateSearch: (s: Record<string, unknown>): { course?: string } =>
    typeof s["course"] === "string" ? { course: s["course"] } : {},
  component: Study,
  head: () => ({
    meta: [
      { title: "Study · Desk Tutor" },
      { name: "description", content: "Study with your desk camera and tutor." },
      { property: "og:title", content: "Study · Desk Tutor" },
      { property: "og:description", content: "Study with your desk camera and tutor." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function Study() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  const { data: courses = [] } = useQuery(coursesQuery);
  const { data: settings } = useQuery(deskSettingsQuery);
  const active = courses.filter((c) => c.status === "active");
  const picked = search.course ?? "";
  const courseId = active.some((c) => c.id === picked) ? picked : (active[0]?.id ?? "");
  const setCourseId = (id: string) => navigate({ search: { course: id }, replace: true });
  const [voiceLocal, setVoice] = useState<boolean | null>(null);
  const [langLocal, setLang] = useState<Lang | null>(null);
  const [modeLocal, setMode] = useState<AnswerMode | null>(null);
  const voice = voiceLocal ?? settings?.voice_on ?? false;
  const lang = langLocal ?? settings?.default_language ?? "en";
  const mode = modeLocal ?? settings?.answer_mode ?? "hints_only";
  const [hint, setHint] = useState(1);
  const desk = useDeskCapture();
  const [calibrating, setCalibrating] = useState(false);
  const [pending, setPending] = useState<ChatMessage[]>([]);
  const [focus, setFocus] = useState<FocusRegion | null>(null);
  const course = active.find((c) => c.id === courseId);
  useEffect(() => {
    if (courseId) localStorage.setItem(STUDY_COURSE_KEY, courseId);
  }, [courseId]);
  const { data: materialCount } = useQuery({
    queryKey: ["material-count", courseId],
    enabled: Boolean(courseId),
    queryFn: async () => {
      const { count, error } = await supabase
        .from("course_materials")
        .select("id", { count: "exact", head: true })
        .eq("course_id", courseId);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const { data: saved = [] } = useQuery({ ...sessionMessagesQuery(courseId || null), enabled: Boolean(courseId) });
  const messages = saved.length || pending.length ? [...saved, ...pending] : WELCOME;
  const days = daysUntil(course?.exam_date ?? null);

  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => setFocus(null), 6000);
    return () => clearTimeout(t);
  }, [focus]);

  const ask = useServerFn(askTutor);
  const busy = pending.length > 0;

  async function tutorSay(kind: TutorInput["mode"], question?: string) {
    // Show the "thinking" bubble (and disable the buttons) while the picture is taken.
    setPending([
      ...(question ? [{ id: newId(), role: "me" as const, text: question }] : []),
      { id: newId(), role: "tutor", text: "", pending: true },
    ]);
    let image: string | null = null;
    if (desk.active) {
      try {
        if (kind === "check") {
          // Check what's on the page NOW: take a fresh Whitelines still first.
          const shot = await desk.freshSnapshot();
          image = shot.image;
          if (desk.whitelines && desk.stream && !shot.fresh)
            toast("Hittade inte hörnkoderna, använder senaste bilden.");
        } else {
          image = await desk.snapshot();
        }
      } catch {
        image = null;
      }
    }
    const history = saved
      .filter((m) => !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 8000) }));
    const input: TutorInput = {
      image,
      mode: kind,
      hintLevel: hint,
      answerMode: mode,
      language: lang,
      courseId: courseId || null,
      history,
      ...(question ? { question } : {}),
    };
    try {
      const out = await runTutorTurn(ask, input);
      if (out.ok) {
        setHint((h) => nextHintLevel(h, kind, out.reply.status));
        if (out.reply.focus_region) setFocus(out.reply.focus_region);
        if (out.cardsAdded) toast.success(`${out.cardsAdded} cards added`);
        if (out.mistakeLogged) qc.invalidateQueries({ queryKey: ["mistakes"] });
        if (out.cardsAdded) qc.invalidateQueries({ queryKey: ["review-cards"] });
      }
    } catch {
      toast.error("Couldn't save this conversation. Check your connection.");
    }
    await qc.invalidateQueries({ queryKey: ["session-messages"] });
    setPending([]);
  }

  return (
    <div className="flex h-screen flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b bg-paper px-6 py-3">
        <Select value={courseId} onValueChange={setCourseId}>
          <SelectTrigger className="w-64 text-base">
            <SelectValue placeholder="Choose course" />
          </SelectTrigger>
          <SelectContent>
            {active.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.code} · {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {course?.current_chapter && (
          <span className="rounded-full bg-accent px-3 py-1 text-sm text-accent-foreground">{course.current_chapter}</span>
        )}
        <div className="ml-auto flex items-center gap-3">
          <Button variant={voice ? "default" : "outline"} size="sm" onClick={() => setVoice(!voice)} title="Voice playback is coming soon">
            {voice ? <Mic className="size-4" /> : <MicOff className="size-4" />} Voice {voice ? "on" : "off"}
          </Button>
          <ToggleGroup type="single" value={lang} onValueChange={(v) => v && setLang(v as Lang)} variant="outline" size="sm">
            <ToggleGroupItem value="en">English</ToggleGroupItem>
            <ToggleGroupItem value="sv">Svenska</ToggleGroupItem>
          </ToggleGroup>
          <Select value={mode} onValueChange={(v) => setMode(v as AnswerMode)}>
            <SelectTrigger className="w-40" aria-label="Answer mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="hints_only">Hints only</SelectItem>
              <SelectItem value="solution_after_hints">Solution after hints</SelectItem>
              <SelectItem value="full">Full solution</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-muted-foreground">Hint</span>
            <ToggleGroup type="single" value={String(hint)} onValueChange={(v) => v && setHint(Number(v))} variant="outline" size="sm">
              {[1, 2, 3].map((n) => (
                <ToggleGroupItem key={n} value={String(n)} aria-label={`Hint level ${n}`}>
                  {n}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[3fr_2fr] gap-5 p-5">
        <div className="flex min-h-0 flex-col gap-4">
          {course && materialCount === 0 && (
            <Link
              to="/courses/$courseId"
              params={{ courseId: course.id }}
              className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-paper px-4 py-2 text-sm hover:underline"
            >
              <BookUp className="size-4 text-primary" /> Ingen kursbok uppladdad – <span className="font-medium text-primary">Ladda upp</span>
            </Link>
          )}
          {days !== null && days >= 0 && days <= 21 && (
            <Link
              to="/mistakes"
              className="flex items-center gap-2 rounded-lg border border-primary/30 bg-accent px-4 py-2 text-sm text-accent-foreground hover:underline"
            >
              <CalendarClock className="size-4" /> Exam in {days} {days === 1 ? "day" : "days"}: review your top mistake topics
            </Link>
          )}
          <CameraErrorBoundary>
            <DeskPanel desk={desk} focus={focus} />
          </CameraErrorBoundary>
          <div className="flex flex-wrap gap-2">
            <Button size="lg" onClick={() => (desk.stream ? desk.stop() : desk.start())}>
              <Video className="size-4" /> {desk.stream ? "Disconnect desk" : "Connect desk"}
            </Button>
            {desk.devices.length > 1 && (
              <Select value={desk.deviceId ?? ""} onValueChange={desk.chooseCamera}>
                <SelectTrigger className="h-10 w-48" aria-label="Camera">
                  <SelectValue placeholder="Camera" />
                </SelectTrigger>
                <SelectContent>
                  {desk.devices.map((d, i) => (
                    <SelectItem key={d.deviceId} value={d.deviceId}>
                      {d.label || `Camera ${i + 1}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <label className="flex h-10 items-center gap-2 rounded-md border bg-paper px-3 text-sm">
              <Switch checked={desk.whitelines} onCheckedChange={desk.setWhitelines} aria-label="Whitelines" />
              Whitelines
            </label>
            {desk.whitelines && (
              <label className="flex h-10 items-center gap-2 rounded-md border bg-paper px-3 text-sm">
                <Switch checked={desk.removeBackground} onCheckedChange={desk.setRemoveBackground} aria-label="Ta bort bakgrund" />
                Ta bort bakgrund
              </label>
            )}
            <Button size="lg" variant="outline" onClick={() => setCalibrating(true)} disabled={!desk.active}>
              <Crop className="size-4" /> Calibrate desk
            </Button>
            <Button size="lg" variant="outline" disabled={busy} onClick={() => tutorSay("check")}>
              <CheckCheck className="size-4" /> Check my work
            </Button>
            <Button size="lg" variant="outline" disabled={busy} onClick={() => tutorSay("hint")}>
              <Lightbulb className="size-4" /> Next hint
            </Button>
            <Button size="lg" variant="outline" disabled={busy} onClick={() => tutorSay("explain")}>
              <MessageCircleQuestion className="size-4" /> Explain this
            </Button>
            <Button size="lg" variant="outline" disabled={busy} onClick={() => tutorSay("cards")}>
              <Layers className="size-4" /> Make review cards
            </Button>
          </div>
        </div>
        <CameraErrorBoundary>
          <CalibrateDialog desk={desk} open={calibrating} onOpenChange={setCalibrating} />
        </CameraErrorBoundary>
        <Conversation
          messages={messages}
          busy={busy}
          onSend={(t) => tutorSay("ask", t)}
        />
      </div>
    </div>
  );
}
