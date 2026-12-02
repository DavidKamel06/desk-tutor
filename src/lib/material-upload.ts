import { supabase } from "@/integrations/supabase/client";
import { detectPageOffset, guessKind, isScanned, splitPage } from "./materials";

export const NO_TEXT_MESSAGE = "Skannad PDF utan text – kan inte läsas än";

export function isPdf(f: File) {
  return f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
}

/** Extract text page by page. pdf.js parses in its own Web Worker. */
async function extractPages(file: File, onPage: (done: number, total: number) => void): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  const workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    pages.push(tc.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join(""));
    page.cleanup();
    onPage(i, doc.numPages);
  }
  await doc.cleanup();
  return pages;
}

/** Upload one PDF: store the original, create the material row, extract text, insert chunks. */
export async function uploadMaterial(
  courseId: string,
  file: File,
  onProgress: (fraction: number, label: string) => void,
): Promise<{ status: "ready" | "no_text" }> {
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
  try {
    onProgress(0, "Laddar upp…");
    const filePath = `${userId}/${courseId}/${mat.id}.pdf`;
    const up = await supabase.storage.from("materials").upload(filePath, file, { contentType: "application/pdf", upsert: true });
    if (up.error) throw up.error;
    await supabase.from("course_materials").update({ file_path: filePath }).eq("id", mat.id);

    const pages = await extractPages(file, (d, t) => onProgress((d / t) * 0.8, `Läser sida ${d} av ${t}`));
    if (isScanned(pages)) {
      await supabase.from("course_materials").update({ status: "no_text", page_count: pages.length }).eq("id", mat.id);
      onProgress(1, NO_TEXT_MESSAGE);
      return { status: "no_text" };
    }
    const rows = pages.flatMap((text, i) =>
      splitPage(text).map((content) => ({ course_id: courseId, material_id: mat.id, page_number: i + 1, content })),
    );
    for (let i = 0; i < rows.length; i += 200) {
      const { error: e } = await supabase.from("material_chunks").insert(rows.slice(i, i + 200));
      if (e) throw e;
      onProgress(0.8 + 0.2 * Math.min(1, (i + 200) / rows.length), "Sparar text…");
    }
    await supabase
      .from("course_materials")
      .update({ status: "ready", page_count: pages.length, page_offset: detectPageOffset(pages) })
      .eq("id", mat.id);
    return { status: "ready" };
  } catch (e) {
    await deleteMaterial(mat.id, null);
    throw e;
  }
}

/** Delete a material: its chunks go with it (cascade), and its stored file. */
export async function deleteMaterial(id: string, filePath: string | null) {
  if (filePath) await supabase.storage.from("materials").remove([filePath]);
  const { error } = await supabase.from("course_materials").delete().eq("id", id);
  if (error) throw error;
}
