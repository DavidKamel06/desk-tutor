import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { AnswerMode, Lang, SetupMode } from "@/lib/study-data";

export type Point = { x: number; y: number };
/** Normalized 0–1 corners in raw-camera coordinates: top-left, top-right, bottom-right, bottom-left. */
export type Corners = [Point, Point, Point, Point];
export type CornersByMode = Partial<Record<SetupMode, Corners>>;

export const DEFAULT_CORNERS: Corners = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.1 },
  { x: 0.9, y: 0.9 },
  { x: 0.1, y: 0.9 },
];

const isPoint = (p: unknown): p is Point =>
  typeof p === "object" && p !== null &&
  Number.isFinite((p as Point).x) && Number.isFinite((p as Point).y);

/** A stored corner set, or null when it isn't 4 finite points; values are clamped to 0–1. */
export function normalizeCorners(v: unknown): Corners | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every(isPoint)) return null;
  const c = (n: number) => Math.min(1, Math.max(0, n));
  return v.map((p) => ({ x: c(p.x), y: c(p.y) })) as Corners;
}

/** Keep only well-formed corner sets per setup mode. */
export function normalizeCornersByMode(v: unknown): CornersByMode {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: CornersByMode = {};
  for (const m of ["tilted", "mirror", "hold"] as const) {
    const c = normalizeCorners((v as Record<string, unknown>)[m]);
    if (c) out[m] = c;
  }
  return out;
}

export type DeskSettings = {
  setup_mode: SetupMode;
  camera_device_id: string | null;
  corners: CornersByMode;
  default_language: Lang;
  answer_mode: AnswerMode;
  voice_on: boolean;
  save_desk_images: boolean;
  /** Whitelines notebook paper: track the 4 corner codes live. */
  whitelines: boolean;
  /** Whitelines: turn the grey paper and lines white, keep the ink. */
  remove_background: boolean;
};

export const deskSettingsQuery = queryOptions({
  queryKey: ["user_settings"],
  queryFn: async (): Promise<DeskSettings> => {
    const { data, error } = await supabase.from("user_settings").select("*").maybeSingle();
    if (error) throw error;
    return {
      setup_mode: (data?.setup_mode as SetupMode | undefined) ?? "tilted",
      camera_device_id: data?.camera_device_id ?? null,
      corners: normalizeCornersByMode(data?.corners),
      default_language: (data?.default_language as Lang | undefined) ?? "en",
      answer_mode: (data?.answer_mode as AnswerMode | undefined) ?? "hints_only",
      voice_on: data?.voice_on ?? false,
      save_desk_images: data?.save_desk_images ?? false,
      whitelines: data?.whitelines ?? true,
      remove_background: data?.remove_background ?? true,
    };
  },
});

export async function saveDeskSettings(patch: Partial<DeskSettings>) {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error("Not signed in");
  const row: {
    user_id: string;
    updated_at: string;
    setup_mode?: string;
    camera_device_id?: string | null;
    corners?: NonNullable<Json>;
    default_language?: string;
    answer_mode?: string;
    voice_on?: boolean;
    save_desk_images?: boolean;
    whitelines?: boolean;
    remove_background?: boolean;
  } = { user_id: u.user.id, updated_at: new Date().toISOString() };
  if (patch.setup_mode) row.setup_mode = patch.setup_mode;
  if (patch.camera_device_id !== undefined) row.camera_device_id = patch.camera_device_id;
  if (patch.corners) row.corners = patch.corners as unknown as NonNullable<Json>;
  if (patch.default_language) row.default_language = patch.default_language;
  if (patch.answer_mode) row.answer_mode = patch.answer_mode;
  if (patch.voice_on !== undefined) row.voice_on = patch.voice_on;
  if (patch.save_desk_images !== undefined) row.save_desk_images = patch.save_desk_images;
  if (patch.whitelines !== undefined) row.whitelines = patch.whitelines;
  if (patch.remove_background !== undefined) row.remove_background = patch.remove_background;
  const { error } = await supabase.from("user_settings").upsert(row);
  if (error) throw error;
}
