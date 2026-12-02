import { mergeEditedFields } from "@/lib/course-edits";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, FolderUp, Save, Trash2, Upload } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { NO_TEXT_MESSAGE, ORIGINAL_NOT_SAVED, deleteMaterial, isPdf, uploadMaterial } from "@/lib/material-upload";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { pageHead } from "@/components/page-shell";
import { MATERIAL_KINDS, courseQuery, materialsQuery, type CourseRow, type CourseUpdate } from "@/lib/courses";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/courses/$courseId")({
  component: CourseDetail,
  head: pageHead("Course", "Edit course details and literature."),
});

type Field = { key: keyof CourseUpdate; label: string; kind: "text" | "area" | "date" | "number" };
const FIELDS: Field[] = [
  { key: "code", label: "Code", kind: "text" },
  { key: "name", label: "Name", kind: "text" },
  { key: "term", label: "Term", kind: "text" },
  { key: "canvas_course_id", label: "Canvas course ID", kind: "number" },
  { key: "current_chapter", label: "Current chapter", kind: "text" },
  { key: "exam_date", label: "Exam date", kind: "date" },
  { key: "description", label: "Description", kind: "area" },
  { key: "syllabus_text", label: "Syllabus", kind: "area" },
  { key: "learning_outcomes", label: "Learning outcomes", kind: "area" },
  { key: "exam_info", label: "Exam info", kind: "area" },
  { key: "my_notes", label: "My notes (how I want help, notation, weak spots)", kind: "area" },
];

function CourseDetail() {
  const { courseId } = Route.useParams();
  const qc = useQueryClient();
  const { data: course, isLoading } = useQuery(courseQuery(courseId));
  const [draft, setDraft] = useState<CourseRow | null>(null);
  useEffect(() => {
    if (course) setDraft(course);
  }, [course]);

  const save = useMutation({
    mutationFn: async (d: CourseRow) => {
      const { id: _id, user_id: _u, created_at: _c, ...rest } = d;
      // Remember hand-edited fields so future imports never overwrite them.
      const manually_edited_fields = course
        ? mergeEditedFields(course, d, course.manually_edited_fields ?? [])
        : (d.manually_edited_fields ?? []);
      const { error } = await supabase
        .from("courses")
        .update({ ...rest, manually_edited_fields })
        .eq("id", courseId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Saved");
      qc.invalidateQueries({ queryKey: ["courses"] });
    },
    onError: () => toast.error("Couldn't save. Try again."),
  });

  if (isLoading || !draft) return <p className="p-10 text-muted-foreground">{isLoading ? "Loading…" : "Course not found."}</p>;

  const set = (key: keyof CourseRow, value: string | null) =>
    setDraft({ ...draft, [key]: key === "canvas_course_id" ? (value ? Number(value) : null) : value });
  const dirty = JSON.stringify(draft) !== JSON.stringify(course);

  return (
    <main className="mx-auto max-w-4xl px-8 py-10">
      <Link to="/courses" className="mb-4 inline-flex items-center gap-1 text-sm text-primary hover:underline">
        <ArrowLeft className="size-4" /> Courses
      </Link>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-muted-foreground">{draft.code}</p>
          <h1 className="text-3xl font-semibold">{draft.name || "Untitled course"}</h1>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button onClick={() => save.mutate(draft)} disabled={!dirty || save.isPending}>
            <Save className="size-4" /> Save
          </Button>
        </div>
      </div>

      <p className="mt-3 text-sm text-muted-foreground">
        New courses are imported by asking Claude: 'import my new courses'.
      </p>

      <Literature courseId={courseId} />

      <Collapsible className="mt-10">
        <CollapsibleTrigger className="group flex items-center gap-2 text-2xl font-semibold">
          <ChevronRight className="size-5 transition-transform group-data-[state=open]:rotate-90" /> Kursinformation
        </CollapsibleTrigger>
        <CollapsibleContent>
      <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-4 rounded-xl border bg-paper p-6">
        <div className="space-y-1.5">
          <Label>Status</Label>
          <Select value={draft.status} onValueChange={(v) => set("status", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="upcoming">Upcoming</SelectItem>
              <SelectItem value="archived">Archived</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Language</Label>
          <Select value={draft.language} onValueChange={(v) => set("language", v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="en">English</SelectItem>
              <SelectItem value="sv">Svenska</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {FIELDS.map((f) => {
          const id = `f-${f.key}`;
          const value = draft[f.key as keyof CourseRow];
          const str = value === null || value === undefined ? "" : String(value);
          return (
            <div key={f.key} className={cn("space-y-1.5", f.kind === "area" && "col-span-2")}>
              <Label htmlFor={id}>{f.label}</Label>
              {f.kind === "area" ? (
                <Textarea id={id} rows={4} value={str} onChange={(e) => set(f.key as keyof CourseRow, e.target.value)} />
              ) : (
                <Input
                  id={id}
                  type={f.kind}
                  value={str}
                  onChange={(e) => set(f.key as keyof CourseRow, f.kind === "date" ? e.target.value || null : e.target.value)}
                />
              )}
            </div>
          );
        })}
      </div>
        </CollapsibleContent>
      </Collapsible>
    </main>
  );
}

function Literature({ courseId }: { courseId: string }) {
  const qc = useQueryClient();
  const { data: materials = [] } = useQuery(materialsQuery(courseId));
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    folderRef.current?.setAttribute("webkitdirectory", "");
  }, []);

  const addRef = useRef<(files: File[]) => void>(() => {});
  // Page-wide drop: the browser must never open a dropped PDF itself.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const onEnter = (e: DragEvent) => {
      e.preventDefault();
      if (hasFiles(e)) {
        depth++;
        setOver(true);
      }
    };
    const onOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setOver(false);
      addRef.current(droppedFiles(e.dataTransfer));
    };
    document.addEventListener("dragenter", onEnter);
    document.addEventListener("dragover", onOver);
    document.addEventListener("dragleave", onLeave);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("dragenter", onEnter);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("dragleave", onLeave);
      document.removeEventListener("drop", onDrop);
    };
  }, []);

  const [progress, setProgress] = useState<{ name: string; fraction: number; label: string } | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["materials", courseId] });
    qc.invalidateQueries({ queryKey: ["courses"] });
  };

  const add = useMutation({
    mutationFn: async (files: File[]) => {
      const pdfs = files.filter(isPdf);
      const skipped = files.length - pdfs.length;
      if (pdfs.length === 0) throw new Error("no-pdf");
      if (skipped) toast.info(`Skipped ${skipped} non-PDF file${skipped === 1 ? "" : "s"}.`);
      let ok = 0;
      for (const f of pdfs) {
        try {
          const r = await uploadMaterial(courseId, f, (fraction, label) => setProgress({ name: f.name, fraction, label }));
          if (r.status === "no_text") toast.warning(`${f.name}: ${NO_TEXT_MESSAGE}`);
          if (!r.originalSaved) toast.info(`${f.name}: ${ORIGINAL_NOT_SAVED}`);
          if (r.partial) toast.warning(`${f.name}: läsningen avbröts – ${r.pages} sidor sparades.`);
          ok++;
        } catch (e) {
          console.error(e);
          toast.error(`Couldn't add ${f.name}.`);
        }
        refresh();
      }
      return ok;
    },
    onSuccess: (n) => n && toast.success(`Added ${n} PDF${n === 1 ? "" : "s"}`),
    onSettled: () => setProgress(null),
    onError: (e) => toast.error(e instanceof Error && e.message === "no-pdf" ? "Only PDF files are accepted." : "Couldn't add files."),
  });

  addRef.current = (files) => {
    if (!add.isPending && files.length) add.mutate(files);
  };

  const remove = useMutation({
    mutationFn: async (m: { id: string; file_path: string | null }) => deleteMaterial(m.id, m.file_path),
    onSuccess: () => {
      toast.success("Removed");
      refresh();
    },
    onError: () => toast.error("Couldn't remove it."),
  });

  const setKind = useMutation({
    mutationFn: async ({ id, kind }: { id: string; kind: string }) => {
      const { error } = await supabase.from("course_materials").update({ kind }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["materials", courseId] }),
  });

  return (
    <section className="mt-8">
      <h2 className="text-2xl font-semibold">Kurslitteratur</h2>
      <div
        className={cn(
          "paper-grain mt-4 flex flex-col items-center rounded-xl border-2 border-dashed bg-paper p-8 text-center",
          over && "border-primary bg-accent",
        )}
      >
        {over && (
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-primary/15 backdrop-blur-sm">
            <div className="rounded-2xl border-2 border-dashed border-primary bg-paper px-12 py-10 text-2xl font-semibold text-primary">
              Släpp PDF:en här
            </div>
          </div>
        )}
        <Upload className="mb-2 size-6 text-primary" />
        <p className="font-medium">Släpp PDF:er var som helst på sidan</p>
        <p className="text-sm text-muted-foreground">Flera filer eller en hel mapp</p>
        <div className="mt-4 flex gap-2">
          <Button size="lg" disabled={add.isPending} onClick={() => fileRef.current?.click()}>
            <Upload className="size-4" /> Välj PDF
          </Button>
          <Button size="lg" disabled={add.isPending} onClick={() => folderRef.current?.click()}>
            <FolderUp className="size-4" /> Välj mapp
          </Button>
        </div>
        {progress && (
          <div className="mt-5 w-full max-w-md text-left">
            <p className="truncate text-sm">{progress.name}</p>
            <Progress value={progress.fraction * 100} className="mt-1" aria-label="Upload progress" />
            <p className="mt-1 text-xs text-muted-foreground">{progress.label}</p>
          </div>
        )}
        <input ref={fileRef} type="file" accept="application/pdf" multiple hidden onChange={(e) => add.mutate(Array.from(e.target.files ?? []))} />
        <input ref={folderRef} type="file" multiple hidden onChange={(e) => add.mutate(Array.from(e.target.files ?? []))} />
      </div>
      {materials.length > 0 && (
        <ul className="mt-4 divide-y rounded-xl border bg-paper">
          {materials.map((m) => (
            <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] items-center gap-4 px-5 py-3">
              <div className="min-w-0">
                <p className="truncate">{m.title}</p>
                {m.status === "ready" && !m.file_path && <p className="text-xs text-muted-foreground">{ORIGINAL_NOT_SAVED}</p>}
                {m.status === "no_text" && <p className="text-xs text-destructive">{NO_TEXT_MESSAGE}</p>}
                {m.page_offset !== 0 && <p className="text-xs text-muted-foreground">Printed page = PDF page − {m.page_offset}</p>}
              </div>
              <Select value={m.kind} onValueChange={(kind) => setKind.mutate({ id: m.id, kind })}>
                <SelectTrigger className="w-36" aria-label="Kind"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MATERIAL_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>{k.replace("_", " ")}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="w-20 text-sm text-muted-foreground">{m.page_count ?? "–"} pages</span>
              <span className="w-24 rounded-full bg-muted px-2 py-0.5 text-center text-xs text-muted-foreground">{m.status.replace("_", " ")}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete ${m.title}`}
                disabled={remove.isPending}
                onClick={() => confirm(`Delete "${m.title}"?`) && remove.mutate(m)}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Files from a drop; falls back to dataTransfer.items when .files is empty. */
function droppedFiles(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  if (dt.files.length) return Array.from(dt.files);
  return Array.from(dt.items)
    .filter((i) => i.kind === "file")
    .map((i) => i.getAsFile())
    .filter((f): f is File => f !== null);
}
