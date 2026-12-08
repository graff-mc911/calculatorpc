/*
  MAISTRO stage 9 — private archive: trash for clients, activity history.

  - clients.deleted_at: clients go to trash instead of being deleted at once
    (projects, calendar_events and project_files already have deleted_at).
  - activity_log: who-did-what history per user, written only by triggers
    (SECURITY DEFINER), readable only by the owner. Nothing is written for
    rows whose owner account no longer exists (account deletion cascades).
  - No existing rows are changed.

  Rollback:
    DROP TRIGGER ... maistro_activity ON each table listed below;
    DROP FUNCTION public.maistro_log_activity();
    DROP TABLE public.activity_log;
    ALTER TABLE public.clients DROP COLUMN deleted_at;
*/

ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE TABLE IF NOT EXISTS public.activity_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entity text NOT NULL,
  entity_id uuid,
  action text NOT NULL CHECK (action IN ('created', 'updated', 'trashed', 'restored', 'deleted')),
  label text,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS activity_log_owner_at_idx ON public.activity_log (owner_id, at DESC);

ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS activity_log_select ON public.activity_log;
CREATE POLICY activity_log_select
  ON public.activity_log FOR SELECT TO authenticated
  USING (owner_id = auth.uid());
-- No insert/update/delete policies: the log cannot be written or edited by clients.

GRANT SELECT ON public.activity_log TO authenticated;

CREATE OR REPLACE FUNCTION public.maistro_log_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec jsonb;
  old_rec jsonb;
  owner uuid;
  act text;
  lbl text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    rec := to_jsonb(OLD);
  ELSE
    rec := to_jsonb(NEW);
  END IF;
  owner := COALESCE(rec->>'user_id', rec->>'owner_id')::uuid;
  IF owner IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = owner) THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    act := 'created';
  ELSIF TG_OP = 'DELETE' THEN
    act := 'deleted';
  ELSE
    old_rec := to_jsonb(OLD);
    IF (rec - 'updated_at') = (old_rec - 'updated_at') THEN
      RETURN NULL; -- nothing but the timestamp changed
    END IF;
    IF old_rec->>'deleted_at' IS NULL AND rec->>'deleted_at' IS NOT NULL THEN
      act := 'trashed';
    ELSIF old_rec->>'deleted_at' IS NOT NULL AND rec->>'deleted_at' IS NULL THEN
      act := 'restored';
    ELSE
      act := 'updated';
    END IF;
  END IF;

  lbl := left(COALESCE(
    rec->>'name', rec->>'title', rec->>'document_number', rec->>'document_no',
    rec->>'original_name', rec->>'storage_path'
  ), 200);

  INSERT INTO public.activity_log (owner_id, entity, entity_id, action, label)
  VALUES (owner, TG_TABLE_NAME, NULLIF(rec->>'id', '')::uuid, act, lbl);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.maistro_log_activity() FROM PUBLIC;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['projects', 'clients', 'invoices', 'calendar_events', 'project_files'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS maistro_activity ON public.%I', t);
      EXECUTE format(
        'CREATE TRIGGER maistro_activity AFTER INSERT OR UPDATE OR DELETE ON public.%I
           FOR EACH ROW EXECUTE FUNCTION public.maistro_log_activity()', t);
    END IF;
  END LOOP;
END $$;
