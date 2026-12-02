import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type CourseRow = Database["public"]["Tables"]["courses"]["Row"];
export type CourseUpdate = Database["public"]["Tables"]["courses"]["Update"];
export type MaterialRow = Database["public"]["Tables"]["course_materials"]["Row"];
export type CourseStatus = "active" | "upcoming" | "archived";
export const MATERIAL_KINDS = ["textbook", "lecture", "exercises", "old_exam", "other"] as const;

export const coursesQuery = queryOptions({
  queryKey: ["courses"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("courses")
      .select("*, course_materials(count)")
      .order("created_at", { ascending: true });
    if (error) throw error;
    return data.map(({ course_materials, ...c }) => ({
      ...c,
      material_count: course_materials[0]?.count ?? 0,
    }));
  },
});

export const courseQuery = (id: string) =>
  queryOptions({
    queryKey: ["courses", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("courses").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export const materialsQuery = (courseId: string) =>
  queryOptions({
    queryKey: ["materials", courseId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("course_materials")
        .select("*")
        .eq("course_id", courseId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data;
    },
  });

export const profileQuery = queryOptions({
  queryKey: ["profile"],
  queryFn: async () => {
    const { data, error } = await supabase.from("student_profiles").select("*").maybeSingle();
    if (error) throw error;
    return data;
  },
});

/** Whole days from today until the exam date; null when there is no date. */
export function daysUntil(date: string | null, today = new Date()): number | null {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const exam = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((exam - now) / 86_400_000);
}
