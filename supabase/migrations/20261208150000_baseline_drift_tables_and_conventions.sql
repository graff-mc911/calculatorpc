/*
  MAISTRO stage 14 — schema baseline for production-only tables + common conventions.

  company_profile, expense_documents and expense_document_items were created by hand in the
  production project and never had a migration, so a fresh database (preview, test project,
  local db-test) was missing them. This migration brings them into version control.

  Safe on production (where the tables already exist):
    * CREATE TABLE IF NOT EXISTS  → no-op there;
    * every column is ADD COLUMN IF NOT EXISTS, nullable or with a default → existing rows untouched;
    * no column is dropped, renamed or retyped, no row is changed or deleted;
    * RLS is enabled (no-op if already on) and owner-only policies are added under new names
      (maistro_*). Existing policies are left as they are;
    * the unique index on company_profile(user_id) is only created when there are no duplicates;
      otherwise a NOTICE is raised and nothing else changes.

  Conventions applied to the rest of the schema (see DATABASE.md):
    * updated_at + touch trigger on invoice_payments, project_prepayments, company_profile,
      expense_documents;
    * activity history trigger on expense_documents.

  Rollback (nothing here deletes data; to undo the additions):
    DROP POLICY IF EXISTS maistro_company_profile_owner ON public.company_profile;
    DROP POLICY IF EXISTS maistro_expense_documents_owner ON public.expense_documents;
    DROP POLICY IF EXISTS maistro_expense_document_items_owner ON public.expense_document_items;
    DROP TRIGGER IF EXISTS maistro_touch ON public.company_profile;   -- same for expense_documents,
                                                                      -- invoice_payments, project_prepayments
    DROP TRIGGER IF EXISTS maistro_activity ON public.expense_documents;
    DROP INDEX IF EXISTS company_profile_user_uidx, expense_documents_user_date_idx,
                         expense_document_items_doc_idx;
    -- added columns (deleted_at, project_id, updated_at …) can stay: they are nullable and unused
    -- by older code. Tables created by this migration on a fresh DB: DROP TABLE … only there.
*/

-- ---------------------------------------------------------------- company_profile
CREATE TABLE IF NOT EXISTS public.company_profile (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.company_profile
  ADD COLUMN IF NOT EXISTS company_name text DEFAULT '',
  ADD COLUMN IF NOT EXISTS address text DEFAULT '',
  ADD COLUMN IF NOT EXISTS phone text DEFAULT '',
  ADD COLUMN IF NOT EXISTS email text DEFAULT '',
  ADD COLUMN IF NOT EXISTS tax_number text DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_name text DEFAULT '',
  ADD COLUMN IF NOT EXISTS iban text DEFAULT '',
  ADD COLUMN IF NOT EXISTS bic text DEFAULT '',
  ADD COLUMN IF NOT EXISTS logo_url text DEFAULT '',
  ADD COLUMN IF NOT EXISTS logo_path text DEFAULT '',
  ADD COLUMN IF NOT EXISTS signature_url text DEFAULT '',
  ADD COLUMN IF NOT EXISTS signature_path text DEFAULT '',
  ADD COLUMN IF NOT EXISTS google_client_ids text DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.company_profile GROUP BY user_id HAVING count(*) > 1) THEN
    RAISE NOTICE 'company_profile has several rows per user — unique index skipped, clean up first';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS company_profile_user_uidx ON public.company_profile (user_id);
  END IF;
END $$;

-- ---------------------------------------------------------------- expense_documents
CREATE TABLE IF NOT EXISTS public.expense_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.expense_documents
  ADD COLUMN IF NOT EXISTS document_type text DEFAULT 'receipt',
  ADD COLUMN IF NOT EXISTS vendor_name text DEFAULT '',
  ADD COLUMN IF NOT EXISTS document_number text,
  ADD COLUMN IF NOT EXISTS document_date date,
  ADD COLUMN IF NOT EXISTS total_amount numeric(14,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS amount_net numeric(14,2),
  ADD COLUMN IF NOT EXISTS vat_amount numeric(14,2),
  ADD COLUMN IF NOT EXISTS vat_rate numeric(5,2),
  ADD COLUMN IF NOT EXISTS vat_enabled boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS currency text DEFAULT 'EUR',
  ADD COLUMN IF NOT EXISTS payment_method text DEFAULT '',
  ADD COLUMN IF NOT EXISTS expense_category text DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS original_file_url text,
  ADD COLUMN IF NOT EXISTS ocr_raw_text text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS client_id uuid,
  ADD COLUMN IF NOT EXISTS invoice_id uuid,
  ADD COLUMN IF NOT EXISTS project_id uuid,
  ADD COLUMN IF NOT EXISTS file_sha256 text,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- Foreign keys only where this migration owns the column definition (constraint absent).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'expense_documents_project_id_fkey') THEN
    ALTER TABLE public.expense_documents
      ADD CONSTRAINT expense_documents_project_id_fkey
      FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'expense_documents_file_sha256_check') THEN
    ALTER TABLE public.expense_documents
      ADD CONSTRAINT expense_documents_file_sha256_check
      CHECK (file_sha256 IS NULL OR file_sha256 ~ '^[0-9a-f]{64}$') NOT VALID;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS expense_documents_user_date_idx
  ON public.expense_documents (user_id, document_date DESC);
CREATE INDEX IF NOT EXISTS expense_documents_user_sha_idx
  ON public.expense_documents (user_id, file_sha256) WHERE file_sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS expense_documents_user_total_date_idx
  ON public.expense_documents (user_id, total_amount, document_date);

-- ---------------------------------------------------------------- expense_document_items
CREATE TABLE IF NOT EXISTS public.expense_document_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_document_id uuid NOT NULL REFERENCES public.expense_documents(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.expense_document_items
  ADD COLUMN IF NOT EXISTS description text DEFAULT '',
  ADD COLUMN IF NOT EXISTS quantity numeric(14,3),
  ADD COLUMN IF NOT EXISTS unit text,
  ADD COLUMN IF NOT EXISTS unit_price numeric(14,2),
  ADD COLUMN IF NOT EXISTS total_price numeric(14,2),
  ADD COLUMN IF NOT EXISTS sort_order integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();

CREATE INDEX IF NOT EXISTS expense_document_items_doc_idx
  ON public.expense_document_items (expense_document_id, sort_order);

-- ---------------------------------------------------------------- RLS (owner only)
ALTER TABLE public.company_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_document_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS maistro_company_profile_owner ON public.company_profile;
CREATE POLICY maistro_company_profile_owner ON public.company_profile
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS maistro_expense_documents_owner ON public.expense_documents;
CREATE POLICY maistro_expense_documents_owner ON public.expense_documents
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND (project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid()))
    AND (client_id IS NULL OR EXISTS (SELECT 1 FROM public.clients c WHERE c.id = client_id AND c.user_id = auth.uid()))
    AND (invoice_id IS NULL OR EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = invoice_id AND i.user_id = auth.uid()))
  );

DROP POLICY IF EXISTS maistro_expense_document_items_owner ON public.expense_document_items;
CREATE POLICY maistro_expense_document_items_owner ON public.expense_document_items
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.expense_documents d WHERE d.id = expense_document_id AND d.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.expense_documents d WHERE d.id = expense_document_id AND d.user_id = auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_profile, public.expense_documents,
  public.expense_document_items TO authenticated;

-- ---------------------------------------------------------------- conventions: updated_at
ALTER TABLE public.invoice_payments ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.project_prepayments ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

CREATE OR REPLACE FUNCTION public.maistro_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['company_profile', 'expense_documents', 'invoice_payments', 'project_prepayments'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS maistro_touch ON public.%I', t);
    EXECUTE format('CREATE TRIGGER maistro_touch BEFORE UPDATE ON public.%I
                      FOR EACH ROW EXECUTE FUNCTION public.maistro_touch_updated_at()', t);
  END LOOP;

  IF to_regprocedure('public.maistro_log_activity()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS maistro_activity ON public.expense_documents;
    CREATE TRIGGER maistro_activity AFTER INSERT OR UPDATE OR DELETE ON public.expense_documents
      FOR EACH ROW EXECUTE FUNCTION public.maistro_log_activity();
  END IF;
END $$;
