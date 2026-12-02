import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Crop } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { askTutor } from "@/lib/tutor.functions";
import type { TutorInput } from "@/lib/tutor-types";
import { useDeskCapture } from "@/hooks/useDeskCapture";
import { CalibrateDialog } from "@/components/study/calibrate-dialog";
import { CheckCheck, Lightbulb, Layers, MessageCircleQuestion, Mic, MicOff, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DeskPanel } from "@/components/study/desk-panel";
import { Conversation } from "@/components/study/conversation";
import { useQuery } from "@tanstack/react-query";
import { coursesQuery } from "@/lib/courses";
import {
  WELCOME,
  newId,
  type AnswerMode,
  type ChatMessage,
  type Lang,
} from "@/lib/study-data";

export const Route = createFileRoute("/_app/study")({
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
  const { data: courses = [] } = useQuery(coursesQuery);
  const active = courses.filter((c) => c.status === "active");
  const [picked, setCourseId] = useState("");
  const courseId = active.some((c) => c.id === picked) ? picked : (active[0]?.id ?? "");
  const [voice, setVoice] = useState(false);
  const [lang, setLang] = useState<Lang>("en");
  const [mode, setMode] = useState<AnswerMode>("hints_only");
  const [hint, setHint] = useState(1);
  const desk = useDeskCapture();
  const [calibrating, setCalibrating] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(WELCOME);
  const course = active.find((c) => c.id === courseId);

  const ask = useServerFn(askTutor);
  const busy = messages.some((m) => m.pending);

  async function tutorSay(kind: TutorInput["mode"], question?: string) {
    let image: string | null = null;
    if (desk.active) {
      try {
        image = await desk.snapshot();
      } catch {
        image = null;
      }
    }
    const history = messages
      .filter((m) => !m.pending && !m.error && m.id !== "w1")
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 8000) }));
    const pendingId = newId();
    setMessages((m) => [
      ...m,
      ...(question ? [{ id: newId(), role: "me" as const, text: question }] : []),
      { id: pendingId, role: "tutor", text: "", pending: true },
    ]);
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
    let msg: ChatMessage;
    try {
      const res = await ask({ data: input });
      msg = res.ok
        ? {
            id: pendingId,
            role: "tutor",
            text:
              res.reply.detail_markdown +
              (res.reply.cards.length
                ? "\n\n" + res.reply.cards.map((c, i) => `**${i + 1}. ${c.front}**\n\n${c.back}`).join("\n\n")
                : ""),
            sources: res.reply.sources,
          }
        : { id: pendingId, role: "tutor", text: res.error, error: true };
    } catch {
      msg = { id: pendingId, role: "tutor", text: "Couldn't reach the tutor. Check your connection and try again.", error: true };
    }
    setMessages((m) => m.map((x) => (x.id === pendingId ? msg : x)));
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
          <Button variant={voice ? "default" : "outline"} size="sm" onClick={() => setVoice(!voice)}>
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
          <DeskPanel desk={desk} />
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
        <CalibrateDialog desk={desk} open={calibrating} onOpenChange={setCalibrating} />
        <Conversation
          messages={messages}
          busy={busy}
          onSend={(t) => tutorSay("ask", t)}
        />
      </div>
    </div>
  );
}
