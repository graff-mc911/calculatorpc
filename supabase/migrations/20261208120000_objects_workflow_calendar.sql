/*
  MAISTRO stage 8 — object workflow, status history, calendar.

  - projects.status: 8 statuses (new, awaiting_approval, planned, in_progress,
    paused, completed, paid, archived). The legacy value 'draft' stays allowed so
    the current production site keeps working until the new UI is deployed;
    the new UI shows 'draft' as 'new'. No existing rows are rewritten.
  - projects: start_date, end_date, status_changed_at, deleted_at (trash, stage 9).
  - project_status_history: written by a trigger, read-only for the owner.
  - calendar_events: owner-scoped events, optionally linked to an object.

  Rollback (only if no row uses a new status yet):
    DROP TABLE public.calendar_events, public.project_status_history;
    DROP FUNCTION public.maistro_log_project_status();
    ALTER TABLE public.projects DROP COLUMN start_date, DROP COLUMN end_date,
      DROP COLUMN status_changed_at, DROP COLUMN deleted_at;
    re-create projects_status_check with ('draft','in_progress','completed','paid').
*/

-- Shared helper (also created by 20261208110000; repeated so this file can run alone).
CREATE OR REPLACE FUNCTION public.maistro_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_status_check;
ALTER TABLE public.projects
  ADD CONSTRAINT projects_status_check
  CHECK (status IN (
    'draft', -- legacy, shown as 'new'
    'new', 'awaiting_approval', 'planned', 'in_progress',
    'paused', 'completed', 'paid', 'archived'
  ));

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS start_date date,
  ADD COLUMN IF NOT EXISTS end_date date,
  ADD COLUMN IF NOT EXISTS status_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_dates_check;
ALTER TABLE public.projects
  ADD CONSTRAINT projects_dates_check
  CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date);

CREATE INDEX IF NOT EXISTS projects_user_dates_idx
  ON public.projects (user_id, start_date)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- Status history
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_status_history_project_idx
  ON public.project_status_history (project_id, changed_at DESC);

ALTER TABLE public.project_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS project_status_history_select ON public.project_status_history;
CREATE POLICY project_status_history_select
  ON public.project_status_history FOR SELECT TO authenticated
  USING (owner_id = auth.uid());
-- No insert/update/delete policies: rows come only from the trigger below.

CREATE OR REPLACE FUNCTION public.maistro_log_project_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.status_changed_at := now();
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.status_changed_at := now();
    INSERT INTO public.project_status_history (project_id, owner_id, from_status, to_status)
    VALUES (NEW.id, NEW.user_id, OLD.status, NEW.status);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.maistro_log_project_status() FROM PUBLIC;

DROP TRIGGER IF EXISTS projects_status_history ON public.projects;
CREATE TRIGGER projects_status_history
  BEFORE INSERT OR UPDATE OF status ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.maistro_log_project_status();

-- ---------------------------------------------------------------------------
-- Calendar
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200),
  kind text NOT NULL DEFAULT 'work'
    CHECK (kind IN ('work', 'visit', 'meeting', 'delivery', 'payment', 'other')),
  event_date date NOT NULL,
  start_time time,
  end_time time,
  notes text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CHECK (start_time IS NULL OR end_time IS NULL OR end_time >= start_time)
);

CREATE INDEX IF NOT EXISTS calendar_events_owner_date_idx
  ON public.calendar_events (owner_id, event_date)
  WHERE deleted_at IS NULL;

ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS calendar_events_select ON public.calendar_events;
CREATE POLICY calendar_events_select
  ON public.calendar_events FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

-- A linked object must belong to the same user (no linking to someone else's object).
DROP POLICY IF EXISTS calendar_events_insert ON public.calendar_events;
CREATE POLICY calendar_events_insert
  ON public.calendar_events FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND (project_id IS NULL OR EXISTS (
      SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid()
    ))
  );

DROP POLICY IF EXISTS calendar_events_update ON public.calendar_events;
CREATE POLICY calendar_events_update
  ON public.calendar_events FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND (project_id IS NULL OR EXISTS (
      SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid()
    ))
  );

DROP POLICY IF EXISTS calendar_events_delete ON public.calendar_events;
CREATE POLICY calendar_events_delete
  ON public.calendar_events FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

DROP TRIGGER IF EXISTS calendar_events_touch ON public.calendar_events;
CREATE TRIGGER calendar_events_touch
  BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.maistro_touch_updated_at();

GRANT SELECT ON public.project_status_history TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.calendar_events TO authenticated;
