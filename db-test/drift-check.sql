\set ON_ERROR_STOP 1
DO $$ BEGIN
  IF (SELECT iban FROM public.company_profile WHERE company_name = 'Legacy GmbH') <> 'DE89LEGACY'
     OR (SELECT total_amount FROM public.expense_documents) <> 19.99
     OR (SELECT description FROM public.expense_document_items) <> 'Шурупи' THEN
    RAISE EXCEPTION 'legacy rows changed';
  END IF;
  RAISE NOTICE 'OK legacy rows preserved byte-for-byte';
  IF (SELECT count(*) FROM information_schema.columns WHERE table_name = 'expense_documents'
      AND column_name IN ('file_sha256','deleted_at','project_id','expense_category','updated_at')) <> 5 THEN
    RAISE EXCEPTION 'missing columns not added';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_name = 'company_profile'
      AND column_name IN ('logo_path','signature_path','google_client_ids','bic')) <> 4 THEN
    RAISE EXCEPTION 'company columns not added';
  END IF;
  RAISE NOTICE 'OK missing columns added to legacy tables';
  IF NOT (SELECT bool_and(relrowsecurity) FROM pg_class WHERE relname IN ('company_profile','expense_documents','expense_document_items')) THEN
    RAISE EXCEPTION 'RLS not enabled on legacy tables';
  END IF;
  RAISE NOTICE 'OK RLS enabled on legacy tables';
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'dddddddd-0000-4000-8000-00000000000d', false);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.expense_document_items) <> 1 OR (SELECT count(*) FROM public.company_profile) <> 1 THEN
    RAISE EXCEPTION 'owner lost access to legacy rows';
  END IF;
  UPDATE public.expense_documents SET notes = 'edited';
  RAISE NOTICE 'OK legacy owner still reads and edits own rows';
END $$;
SELECT set_config('request.jwt.claim.sub', 'eeeeeeee-0000-4000-8000-00000000000e', false);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.expense_documents) <> 0 THEN RAISE EXCEPTION 'stranger sees legacy rows'; END IF;
  RAISE NOTICE 'OK stranger sees no legacy rows';
END $$;
RESET ROLE;
