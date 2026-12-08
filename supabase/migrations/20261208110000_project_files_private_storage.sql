-- MAISTRO stage 7/9: private archive of files per object (photos, annotated photos, drawings, documents).
-- Private bucket, owner-only access, soft delete (trash), link original ↔ processed version.
-- NOT applied to production yet: test on a separate database first (db-test/run.sh).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'project-files', 'project-files', false, 20 * 1024 * 1024,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/svg+xml',
        'application/pdf', 'text/csv',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel', 'application/zip']
)
ON CONFLICT (id) DO UPDATE SET public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.project_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT 'other' CHECK (category IN (
    'photo', 'photo_before', 'photo_after', 'photo_annotated', 'drawing', 'receipt', 'invoice',
    'contract', 'estimate', 'act', 'warranty', 'report', 'other')),
  storage_path text NOT NULL UNIQUE CHECK (char_length(storage_path) BETWEEN 3 AND 500),
  original_name text CHECK (char_length(original_name) <= 255),
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20 * 1024 * 1024),
  derived_from uuid REFERENCES public.project_files(id) ON DELETE SET NULL,
  note text CHECK (char_length(note) <= 2000),
  document_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  -- path must live in the owner's folder: {owner_id}/...
  CONSTRAINT project_files_path_owner CHECK (split_part(storage_path, '/', 1) = owner_id::text)
);

CREATE INDEX IF NOT EXISTS project_files_owner_project_idx ON public.project_files (owner_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS project_files_owner_deleted_idx ON public.project_files (owner_id, deleted_at);

CREATE OR REPLACE FUNCTION public.maistro_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS project_files_touch ON public.project_files;
CREATE TRIGGER project_files_touch BEFORE UPDATE ON public.project_files
  FOR EACH ROW EXECUTE FUNCTION public.maistro_touch_updated_at();

-- Owner cannot be changed after insert (prevents ownership spoofing via UPDATE).
CREATE OR REPLACE FUNCTION public.maistro_lock_owner() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'owner_id is immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS project_files_lock_owner ON public.project_files;
CREATE TRIGGER project_files_lock_owner BEFORE UPDATE ON public.project_files
  FOR EACH ROW EXECUTE FUNCTION public.maistro_lock_owner();

-- Ownership check that does not re-enter project_files RLS (avoids policy recursion).
CREATE OR REPLACE FUNCTION public.maistro_file_owned_by(p_file uuid, p_owner uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.project_files WHERE id = p_file AND owner_id = p_owner)
$$;
REVOKE ALL ON FUNCTION public.maistro_file_owned_by(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.maistro_file_owned_by(uuid, uuid) TO authenticated, service_role;

ALTER TABLE public.project_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS project_files_select ON public.project_files;
CREATE POLICY project_files_select ON public.project_files FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS project_files_insert ON public.project_files;
CREATE POLICY project_files_insert ON public.project_files FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND (project_id IS NULL OR EXISTS (
      SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = (SELECT auth.uid())))
    AND (derived_from IS NULL OR public.maistro_file_owned_by(derived_from, (SELECT auth.uid())))
  );

DROP POLICY IF EXISTS project_files_update ON public.project_files;
CREATE POLICY project_files_update ON public.project_files FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND (project_id IS NULL OR EXISTS (
      SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = (SELECT auth.uid())))
  );

DROP POLICY IF EXISTS project_files_delete ON public.project_files;
CREATE POLICY project_files_delete ON public.project_files FOR DELETE TO authenticated
  USING (owner_id = (SELECT auth.uid()));

REVOKE ALL ON public.project_files FROM anon;

-- Storage: only the owner's folder in the private bucket.
DROP POLICY IF EXISTS "project-files owner read" ON storage.objects;
CREATE POLICY "project-files owner read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'project-files' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS "project-files owner insert" ON storage.objects;
CREATE POLICY "project-files owner insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'project-files' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS "project-files owner update" ON storage.objects;
CREATE POLICY "project-files owner update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'project-files' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)
  WITH CHECK (bucket_id = 'project-files' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS "project-files owner delete" ON storage.objects;
CREATE POLICY "project-files owner delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'project-files' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
