/*
  MAISTRO stage 10 — receipt duplicate detection.

  expense_documents exists only in production (not created by earlier migrations), so
  every statement is guarded with IF EXISTS. Adds a SHA-256 of the scanned file so the
  same photo is recognised as a duplicate on any device, and indexes for the lookup.
  No existing rows are changed.

  Rollback: DROP INDEX IF EXISTS expense_documents_user_sha_idx, expense_documents_user_total_date_idx;
            ALTER TABLE public.expense_documents DROP COLUMN IF EXISTS file_sha256;
*/
DO $$
BEGIN
  IF to_regclass('public.expense_documents') IS NULL THEN
    RAISE NOTICE 'expense_documents missing — skip receipt dedupe migration';
    RETURN;
  END IF;
  ALTER TABLE public.expense_documents ADD COLUMN IF NOT EXISTS file_sha256 text
    CHECK (file_sha256 IS NULL OR file_sha256 ~ '^[0-9a-f]{64}$');
  CREATE INDEX IF NOT EXISTS expense_documents_user_sha_idx
    ON public.expense_documents (user_id, file_sha256) WHERE file_sha256 IS NOT NULL;
  CREATE INDEX IF NOT EXISTS expense_documents_user_total_date_idx
    ON public.expense_documents (user_id, total_amount, document_date);
END $$;
