import { supabase } from "@/integrations/supabase/client";
import { detectPageOffset, guessKind, splitPage } from "./materials";

export const NO_TEXT_MESSAGE = "Skannad PDF utan text – kan inte läsas än";

export function isPdf(f: File) {
  return f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
}

const isScanned = (chars: number, pages: number) => chars < Math.max(50, pages * 20);

export const ORIGINAL_NOT_SAVED = "Originalfilen sparades inte (för stor) – texten är sparad";
const MAX_ORIGINAL_BYTES = 45 * 1024 * 1024;
const FLUSH_EVERY = 50;

export type UploadResult = { status: "ready" | "no_text"; originalSaved: boolean; partial: boolean; pages: number };

/**
 * Upload one PDF: create the material row, try to store the original (optional), then read text
 * page by page and insert chunks every ~50 pages. A storage failure never stops the text import;
 * an extraction failure keeps the pages already saved.
 */
export async function uploadMaterial(
  courseId: string,
  file: File,
  onProgress: (fraction: number, label: string) => void,
): Promise<UploadResult> {
  const { data: u } = await supabase.auth.getUser();
  const userId = u.user?.id;
  if (!userId) throw new Error("not-signed-in");
  const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
  const { data: mat, error } = await supabase
    .from("course_materials")
    .insert({ course_id: courseId, title: file.name.replace(/\.pdf$/i, ""), kind: guessKind(path), status: "processing" })
    .select("id")
    .single();
  if (error) throw error;

  let originalSaved = false;
  if (file.size <= MAX_ORIGINAL_BYTES) {
    try {
      onProgress(0, "Laddar upp…");
      const filePath = `${userId}/${courseId}/${mat.id}.pdf`;
      const up = await supabase.storage.from("materials").upload(filePath, file, { contentType: "application/pdf", upsert: true });
      if (!up.error) {
        await supabase.from("course_materials").update({ file_path: filePath }).eq("id", mat.id);
        originalSaved = true;
      }
    } catch (e) {
      console.warn("original not stored", e);
    }
  }

  // Only short page edges are kept, for page-offset detection.
  const edges: string[] = [];
  let chars = 0;
  let done = 0;
  let total = 0;
  let buffer: { course_id: string; material_id: string; page_number: number; content: string }[] = [];
  const flush = async () => {
    for (let i = 0; i < buffer.length; i += 200) {
      const { error: e } = await supabase.from("material_chunks").insert(buffer.slice(i, i + 200));
      if (e) throw e;
    }
    buffer = [];
  };

  let partial = false;
  try {
    const pdfjs = await import("pdfjs-dist");
    const workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
    // pdf.js parses in its own Web Worker.
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    total = doc.numPages;
    for (let i = 1; i <= total; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const text = tc.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("").trim();
      page.cleanup();
      chars += text.length;
      edges.push(text.length > 40 ? `${text.slice(0, 20)} … ${text.slice(-20)}` : text);
      for (const content of splitPage(text)) buffer.push({ course_id: courseId, material_id: mat.id, page_number: i, content });
      if (i % FLUSH_EVERY === 0) await flush();
      done = i;
      onProgress(done / total, `Läser sida ${done} av ${total}`);
    }
    await flush();
    await doc.cleanup();
  } catch (e) {
    console.error("extraction stopped", e);
    if (done === 0) {
      await deleteMaterial(mat.id, null);
      throw e;
    }
    partial = true;
  }

  if (!partial && isScanned(chars, total)) {
    await supabase.from("course_materials").update({ status: "no_text", page_count: total }).eq("id", mat.id);
    onProgress(1, NO_TEXT_MESSAGE);
    return { status: "no_text", originalSaved, partial, pages: total };
  }
  await supabase
    .from("course_materials")
    .update({ status: "ready", page_count: done, page_offset: detectPageOffset(edges) })
    .eq("id", mat.id);
  onProgress(1, "Klar");
  return { status: "ready", originalSaved, partial, pages: done };
}

/** Delete a material: its chunks go with it (cascade), and its stored file. */
export async function deleteMaterial(id: string, filePath: string | null) {
  if (filePath) await supabase.storage.from("materials").remove([filePath]);
  const { error } = await supabase.from("course_materials").delete().eq("id", id);
  if (error) throw error;
}
