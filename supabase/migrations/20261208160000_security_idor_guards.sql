/*
  MAISTRO stage 15 — IDOR guards for older tables.

  The original policies on invoices / projects / receipts only check user_id = auth.uid(). A crafted
  request could therefore attach the caller's own invoice to *another* user's client or object id
  (the foreign key only checks that the id exists). The caller still cannot read the other user's
  data, but the link pollutes the victim's object (cascade / SET NULL on delete, project totals).

  Fix without touching existing policies: RESTRICTIVE policies are AND-ed with whatever permissive
  policies exist (in migrations or added by hand in production). Rows already stored are not checked
  (USING is true), so nothing that works today stops working; only new or changed links are validated.

  Rollback:
    DROP POLICY IF EXISTS maistro_invoices_links_ins ON public.invoices;
    DROP POLICY IF EXISTS maistro_invoices_links_upd ON public.invoices;
    DROP POLICY IF EXISTS maistro_projects_links_ins ON public.projects;
    DROP POLICY IF EXISTS maistro_projects_links_upd ON public.projects;
    DROP FUNCTION IF EXISTS public.maistro_owns_client(uuid), public.maistro_owns_project(uuid),
                            public.maistro_owns_invoice(uuid);
*/

-- SECURITY INVOKER helpers: they run as the caller, so RLS on clients/projects applies — a foreign
-- id is simply invisible and the check fails.
CREATE OR REPLACE FUNCTION public.maistro_owns_client(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT cid IS NULL OR EXISTS (SELECT 1 FROM public.clients c WHERE c.id = cid AND c.user_id = auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.maistro_owns_project(pid uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT pid IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = pid AND p.user_id = auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.maistro_owns_invoice(iid uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT iid IS NULL OR EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = iid AND i.user_id = auth.uid());
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'project_id') THEN
    DROP POLICY IF EXISTS maistro_invoices_links_ins ON public.invoices;
    CREATE POLICY maistro_invoices_links_ins ON public.invoices AS RESTRICTIVE FOR INSERT TO authenticated
      WITH CHECK (public.maistro_owns_client(client_id) AND public.maistro_owns_project(project_id));
    DROP POLICY IF EXISTS maistro_invoices_links_upd ON public.invoices;
    CREATE POLICY maistro_invoices_links_upd ON public.invoices AS RESTRICTIVE FOR UPDATE TO authenticated
      USING (true)
      WITH CHECK (public.maistro_owns_client(client_id) AND public.maistro_owns_project(project_id));
  END IF;

  DROP POLICY IF EXISTS maistro_projects_links_ins ON public.projects;
  CREATE POLICY maistro_projects_links_ins ON public.projects AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK (public.maistro_owns_client(client_id));
  DROP POLICY IF EXISTS maistro_projects_links_upd ON public.projects;
  CREATE POLICY maistro_projects_links_upd ON public.projects AS RESTRICTIVE FOR UPDATE TO authenticated
    USING (true) WITH CHECK (public.maistro_owns_client(client_id));
END $$;
