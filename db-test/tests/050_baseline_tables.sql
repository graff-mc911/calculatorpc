-- Production-only tables now created by migration: owner isolation, child rows, conventions.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.local'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@test.local');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
INSERT INTO public.company_profile (user_id, company_name, iban) VALUES (auth.uid(), 'Firma A', 'DE00A');
INSERT INTO public.projects (id, user_id, name) VALUES ('aaaa0000-0000-4000-8000-00000000000a', auth.uid(), 'Об''єкт A');
INSERT INTO public.expense_documents (id, user_id, vendor_name, document_number, document_date, total_amount, project_id)
  VALUES ('eeee0000-0000-4000-8000-00000000000e', auth.uid(), 'Bauhaus', 'R-1', '2026-12-01', 123.45,
          'aaaa0000-0000-4000-8000-00000000000a');
INSERT INTO public.expense_document_items (expense_document_id, description, sort_order)
  VALUES ('eeee0000-0000-4000-8000-00000000000e', 'Цемент', 0);

DO $$ BEGIN
  BEGIN
    INSERT INTO public.company_profile (user_id, company_name) VALUES (auth.uid(), 'Second');
    RAISE EXCEPTION 'second company_profile row allowed';
  EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'OK one company profile per user'; END;
  IF (SELECT total_amount FROM public.expense_documents) <> 123.45 THEN RAISE EXCEPTION 'amount not exact'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.activity_log WHERE entity = 'expense_documents' AND action = 'created') THEN
    RAISE EXCEPTION 'expense document not in history';
  END IF;
  RAISE NOTICE 'OK expense document stored exactly and logged';
  BEGIN
    UPDATE public.expense_documents SET file_sha256 = 'not-a-hash';
    RAISE EXCEPTION 'bad hash accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK file hash format enforced'; END;
END $$;

-- user B: sees nothing, cannot write into A's rows or attach to A's objects
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM public.company_profile) <> 0 THEN RAISE EXCEPTION 'B sees A company'; END IF;
  IF (SELECT count(*) FROM public.expense_documents) <> 0 THEN RAISE EXCEPTION 'B sees A expenses'; END IF;
  IF (SELECT count(*) FROM public.expense_document_items) <> 0 THEN RAISE EXCEPTION 'B sees A items'; END IF;
  UPDATE public.company_profile SET iban = 'HACK';
  UPDATE public.expense_documents SET total_amount = 0;
  DELETE FROM public.expense_document_items;
  RAISE NOTICE 'OK user B sees no company, expenses or items of A';
  BEGIN
    INSERT INTO public.expense_document_items (expense_document_id, description)
      VALUES ('eeee0000-0000-4000-8000-00000000000e', 'injected');
    RAISE EXCEPTION 'B added item to A document';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK B cannot add items to A document'; END;
  BEGIN
    INSERT INTO public.expense_documents (user_id, vendor_name, project_id)
      VALUES (auth.uid(), 'x', 'aaaa0000-0000-4000-8000-00000000000a');
    RAISE EXCEPTION 'B linked expense to A object';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK B cannot link expense to A object (IDOR)'; END;
  BEGIN
    INSERT INTO public.company_profile (user_id, company_name) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'fake');
    RAISE EXCEPTION 'B wrote profile for A';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK B cannot write a profile as A'; END;
END $$;

SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
DO $$ BEGIN
  IF (SELECT iban FROM public.company_profile) <> 'DE00A'
     OR (SELECT total_amount FROM public.expense_documents) <> 123.45
     OR (SELECT count(*) FROM public.expense_document_items) <> 1 THEN
    RAISE EXCEPTION 'B changed A data';
  END IF;
  RAISE NOTICE 'OK A data unchanged after B attempts';
END $$;

-- trashing a project keeps the expense; hard-deleting it unlinks (no orphan reference)
RESET ROLE;
DELETE FROM public.projects WHERE id = 'aaaa0000-0000-4000-8000-00000000000a';
DO $$ BEGIN
  IF (SELECT project_id FROM public.expense_documents) IS NOT NULL THEN RAISE EXCEPTION 'dangling project_id'; END IF;
  RAISE NOTICE 'OK project delete unlinks expense, keeps money record';
END $$;
DELETE FROM auth.users WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.expense_document_items) OR EXISTS (SELECT 1 FROM public.company_profile) THEN
    RAISE EXCEPTION 'rows left after account deletion';
  END IF;
  RAISE NOTICE 'OK account deletion cascades to company, expenses, items';
END $$;
ROLLBACK;
