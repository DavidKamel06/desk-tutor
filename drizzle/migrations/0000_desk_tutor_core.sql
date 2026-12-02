CREATE TABLE public.student_profiles (
  user_id uuid PRIMARY KEY,
  program text NOT NULL DEFAULT '',
  university text NOT NULL DEFAULT '',
  background text NOT NULL DEFAULT '',
  preferred_language text NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en','sv')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_profiles TO authenticated;
GRANT ALL ON public.student_profiles TO service_role;
ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner only" ON public.student_profiles FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  code text NOT NULL DEFAULT '',
  name text NOT NULL DEFAULT '',
  canvas_course_id bigint,
  term text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','upcoming','archived')),
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('sv','en')),
  description text NOT NULL DEFAULT '',
  syllabus_text text NOT NULL DEFAULT '',
  learning_outcomes text NOT NULL DEFAULT '',
  exam_info text NOT NULL DEFAULT '',
  exam_date date,
  current_chapter text NOT NULL DEFAULT '',
  my_notes text NOT NULL DEFAULT '',
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX courses_user_idx ON public.courses (user_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.courses TO authenticated;
GRANT ALL ON public.courses TO service_role;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner only" ON public.courses FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.course_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('textbook','lecture','exercises','old_exam','other')),
  file_path text,
  page_count integer,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','ready','no_text')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX course_materials_course_idx ON public.course_materials (course_id);
CREATE INDEX course_materials_user_idx ON public.course_materials (user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_materials TO authenticated;
GRANT ALL ON public.course_materials TO service_role;
ALTER TABLE public.course_materials ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner only" ON public.course_materials FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.material_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  material_id uuid NOT NULL REFERENCES public.course_materials(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  page_number integer,
  content text NOT NULL DEFAULT '',
  search tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(content,''))) STORED
);
CREATE INDEX material_chunks_search_idx ON public.material_chunks USING gin (search);
CREATE INDEX material_chunks_material_idx ON public.material_chunks (material_id);
CREATE INDEX material_chunks_course_idx ON public.material_chunks (course_id);
CREATE INDEX material_chunks_user_idx ON public.material_chunks (user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.material_chunks TO authenticated;
GRANT ALL ON public.material_chunks TO service_role;
ALTER TABLE public.material_chunks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner only" ON public.material_chunks FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  course_id uuid REFERENCES public.courses(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON public.sessions (user_id, created_at DESC);
CREATE INDEX sessions_course_idx ON public.sessions (course_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sessions TO authenticated;
GRANT ALL ON public.sessions TO service_role;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner only" ON public.sessions FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('tutor','me')),
  content text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'done',
  topic text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_session_idx ON public.messages (session_id, created_at);
CREATE INDEX messages_user_idx ON public.messages (user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.messages TO authenticated;
GRANT ALL ON public.messages TO service_role;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner only" ON public.messages FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.mistakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE,
  topic text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mistakes_user_idx ON public.mistakes (user_id, created_at DESC);
CREATE INDEX mistakes_course_idx ON public.mistakes (course_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mistakes TO authenticated;
GRANT ALL ON public.mistakes TO service_role;
ALTER TABLE public.mistakes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner only" ON public.mistakes FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.review_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE,
  front text NOT NULL DEFAULT '',
  back text NOT NULL DEFAULT '',
  due_at timestamptz NOT NULL DEFAULT now(),
  interval_days numeric NOT NULL DEFAULT 0,
  ease numeric NOT NULL DEFAULT 2.5,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX review_cards_user_due_idx ON public.review_cards (user_id, due_at);
CREATE INDEX review_cards_course_idx ON public.review_cards (course_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.review_cards TO authenticated;
GRANT ALL ON public.review_cards TO service_role;
ALTER TABLE public.review_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner only" ON public.review_cards FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.seed_my_account()
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN; END IF;
  INSERT INTO public.student_profiles (user_id, program, university, background, preferred_language)
  VALUES (uid, 'Datateknik (Computer Engineering), Chalmers', 'Chalmers University of Technology',
    'Completed: TMV200/TMV211 discrete math, TDA555 functional programming (Haskell), DAT044 object-oriented programming (Java), EDA452 computer engineering fundamentals, TMV216 linear algebra, EDA482 machine-oriented programming (C/assembly), TMV170 calculus/analysis, EDA343 computer communication, MVE055 mathematical statistics and discrete mathematics, DAT290 computer engineering project.',
    'en')
  ON CONFLICT (user_id) DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM public.courses WHERE user_id = uid) THEN
    INSERT INTO public.courses (user_id, code, name, canvas_course_id, term, status, language) VALUES
      (uid, 'DAT038 / DIT183', 'Data structures and algorithms', 41410, 'lp2 HT26', 'active', 'en'),
      (uid, 'TIF085', 'Fysik för ingenjörer', 41325, 'lp2 HT26', 'active', 'sv');
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.seed_my_account() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.seed_my_account() TO authenticated;

CREATE POLICY "Owner reads materials files" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'materials' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Owner uploads materials files" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'materials' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Owner updates materials files" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'materials' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Owner deletes materials files" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'materials' AND (storage.foldername(name))[1] = (select auth.uid())::text);