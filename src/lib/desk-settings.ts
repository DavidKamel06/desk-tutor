import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { SetupMode } from "@/lib/study-data";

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

export type DeskSettings = { setup_mode: SetupMode; camera_device_id: string | null; corners: CornersByMode };

export const deskSettingsQuery = queryOptions({
  queryKey: ["user_settings"],
  queryFn: async (): Promise<DeskSettings> => {
    const { data, error } = await supabase.from("user_settings").select("*").maybeSingle();
    if (error) throw error;
    return {
      setup_mode: (data?.setup_mode as SetupMode | undefined) ?? "tilted",
      camera_device_id: data?.camera_device_id ?? null,
      corners: (data?.corners as unknown as CornersByMode | undefined) ?? {},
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
  } = { user_id: u.user.id, updated_at: new Date().toISOString() };
  if (patch.setup_mode) row.setup_mode = patch.setup_mode;
  if (patch.camera_device_id !== undefined) row.camera_device_id = patch.camera_device_id;
  if (patch.corners) row.corners = patch.corners as unknown as NonNullable<Json>;
  const { error } = await supabase.from("user_settings").upsert(row);
  if (error) throw error;
}
