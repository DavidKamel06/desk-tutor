import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCheck, Lightbulb, Layers, MessageCircleQuestion, Mic, MicOff, Video } from "lucide-react";
import { toast } from "sonner";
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
  placeholderReply,
  type AnswerMode,
  type ChatMessage,
  type Lang,
  type SetupMode,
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
  const [mode, setMode] = useState<AnswerMode>("socratic");
  const [hint, setHint] = useState(1);
  const [setup, setSetup] = useState<SetupMode>("tilted");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(WELCOME);
  const course = active.find((c) => c.id === courseId);

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  const tutorSay = (action: string) =>
    setMessages((m) => [...m, { id: newId(), role: "tutor", text: placeholderReply(action, lang, hint) }]);

  async function connectDesk() {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      setStream(null);
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
      setStream(s);
    } catch {
      toast.error("Couldn't open the camera. Allow camera access in your browser and try again.");
    }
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
              <SelectItem value="socratic">Guide me</SelectItem>
              <SelectItem value="steps">Step by step</SelectItem>
              <SelectItem value="solution">Full solution</SelectItem>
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
          <DeskPanel stream={stream} setup={setup} onSetup={setSetup} />
          <div className="flex flex-wrap gap-2">
            <Button size="lg" onClick={connectDesk}>
              <Video className="size-4" /> {stream ? "Disconnect desk" : "Connect desk"}
            </Button>
            <Button size="lg" variant="outline" onClick={() => tutorSay("check")}>
              <CheckCheck className="size-4" /> Check my work
            </Button>
            <Button size="lg" variant="outline" onClick={() => tutorSay("hint")}>
              <Lightbulb className="size-4" /> Next hint
            </Button>
            <Button size="lg" variant="outline" onClick={() => tutorSay("explain")}>
              <MessageCircleQuestion className="size-4" /> Explain this
            </Button>
            <Button size="lg" variant="outline" onClick={() => tutorSay("cards")}>
              <Layers className="size-4" /> Make review cards
            </Button>
          </div>
        </div>
        <Conversation
          messages={messages}
          onSend={(t) => {
            setMessages((m) => [...m, { id: newId(), role: "me", text: t }]);
            setTimeout(() => tutorSay("ask"), 400);
          }}
        />
      </div>
    </div>
  );
}
