import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { coursesQuery } from "@/lib/courses";
import { NO_TEXT_MESSAGE, ORIGINAL_NOT_SAVED, isPdf, uploadMaterial } from "@/lib/material-upload";

export const STUDY_COURSE_KEY = "desk-tutor:study-course";

/** Files from a drop; falls back to dataTransfer.items when .files is empty. */
export function droppedFiles(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  if (dt.files.length) return Array.from(dt.files);
  return Array.from(dt.items)
    .filter((i) => i.kind === "file")
    .map((i) => i.getAsFile())
    .filter((f): f is File => f !== null);
}

/**
 * One page-wide PDF drop target for every signed-in page. The browser never opens a dropped file;
 * PDFs go to the open course page's course, else the course last picked on Study, else the first active one.
 */
export function PdfDropZone() {
  const qc = useQueryClient();
  const params = useParams({ strict: false }) as { courseId?: string };
  const { data: courses = [] } = useQuery(coursesQuery);
  const [over, setOver] = useState(false);
  const busy = useRef(false);

  const active = courses.filter((c) => c.status === "active");
  const stored = typeof window === "undefined" ? null : localStorage.getItem(STUDY_COURSE_KEY);
  const target =
    courses.find((c) => c.id === params.courseId) ??
    active.find((c) => c.id === stored) ??
    active[0] ??
    null;

  const targetRef = useRef(target);
  targetRef.current = target;

  const upload = async (files: File[]) => {
    const course = targetRef.current;
    const pdfs = files.filter(isPdf);
    if (!files.length) return;
    if (!pdfs.length) return void toast.error("Bara PDF-filer kan laddas upp.");
    if (!course) return void toast.error("Ingen aktiv kurs att ladda upp till.");
    if (busy.current) return void toast.info("En uppladdning pågår redan.");
    busy.current = true;
    const id = "pdf-upload";
    let ok = 0;
    for (const f of pdfs) {
      try {
        toast.loading(`${f.name}: Laddar upp…`, { id, duration: Infinity, position: "bottom-right" });
        const r = await uploadMaterial(course.id, f, (_fr, label) =>
          toast.loading(`${f.name}: ${label}`, { id, duration: Infinity, position: "bottom-right" }),
        );
        if (r.status === "no_text") toast.warning(`${f.name}: ${NO_TEXT_MESSAGE}`);
        if (!r.originalSaved) toast.info(`${f.name}: ${ORIGINAL_NOT_SAVED}`);
        if (r.partial) toast.warning(`${f.name}: läsningen avbröts – ${r.pages} sidor sparades.`);
        ok++;
      } catch (e) {
        console.error(e);
        toast.error(`Kunde inte lägga till ${f.name}.`);
      }
      qc.invalidateQueries({ queryKey: ["materials", course.id] });
      qc.invalidateQueries({ queryKey: ["courses"] });
      qc.invalidateQueries({ queryKey: ["material-count", course.id] });
    }
    toast.dismiss(id);
    busy.current = false;
    if (ok)
      toast.success(
        <span>
          {ok} PDF uppladdad{ok === 1 ? "" : "e"} till {course.code}.{" "}
          <Link to="/courses/$courseId" params={{ courseId: course.id }} className="font-medium text-primary underline">
            Öppna kursen
          </Link>
        </span>,
        { position: "bottom-right" },
      );
  };
  const uploadRef = useRef(upload);
  uploadRef.current = upload;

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
      void uploadRef.current(droppedFiles(e.dataTransfer));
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

  if (!over) return null;
  const onCoursePage = Boolean(params.courseId);
  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-primary/15 backdrop-blur-sm">
      <div className="max-w-xl rounded-2xl border-2 border-dashed border-primary bg-paper px-12 py-10 text-center text-2xl font-semibold text-primary">
        {onCoursePage || !target ? "Släpp PDF:en här" : `Släpp för att ladda upp till ${target.code} · ${target.name}`}
      </div>
    </div>
  );
}
