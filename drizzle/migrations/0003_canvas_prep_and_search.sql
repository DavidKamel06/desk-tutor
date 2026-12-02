ALTER TABLE public.courses
  ADD COLUMN manually_edited_fields text[] NOT NULL DEFAULT '{}',
  ADD COLUMN literature_list jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.course_materials ADD COLUMN page_offset integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.search_material_chunks(p_course_id uuid, p_query text, p_limit int DEFAULT 6)
RETURNS TABLE (material_id uuid, title text, page_number integer, content text, rank real)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT c.material_id, m.title, c.page_number, c.content,
         ts_rank(c.search, websearch_to_tsquery('simple', p_query)) AS rank
  FROM public.material_chunks c
  JOIN public.course_materials m ON m.id = c.material_id
  WHERE c.course_id = p_course_id
    AND c.search @@ websearch_to_tsquery('simple', p_query)
  ORDER BY rank DESC
  LIMIT greatest(1, least(coalesce(p_limit, 6), 50));
$$;
REVOKE EXECUTE ON FUNCTION public.search_material_chunks(uuid, text, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.search_material_chunks(uuid, text, int) TO authenticated, service_role;