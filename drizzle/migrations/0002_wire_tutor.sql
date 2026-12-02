ALTER TABLE public.user_settings
  ADD COLUMN default_language text NOT NULL DEFAULT 'en' CHECK (default_language IN ('en','sv')),
  ADD COLUMN answer_mode text NOT NULL DEFAULT 'hints_only' CHECK (answer_mode IN ('hints_only','solution_after_hints','full')),
  ADD COLUMN voice_on boolean NOT NULL DEFAULT false,
  ADD COLUMN save_desk_images boolean NOT NULL DEFAULT false;
ALTER TABLE public.sessions ADD COLUMN session_date date NOT NULL DEFAULT current_date;
CREATE UNIQUE INDEX sessions_user_course_day_idx ON public.sessions (user_id, course_id, session_date);
ALTER TABLE public.messages ADD COLUMN sources jsonb NOT NULL DEFAULT '[]'::jsonb;