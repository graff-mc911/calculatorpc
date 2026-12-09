-- Sites stage 8: privacy. Document buckets are private; the app owner (admin) cannot read clients'
-- business data or files; deleting the account removes every row about the person.
\set ON_ERROR_STOP 1
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id IN ('scanned-documents', 'uploaded-invoices', 'invoice-pdfs', 'project-files') AND public) THEN
    RAISE EXCEPTION 'document bucket still public: %', (SELECT array_agg(id) FROM storage.buckets WHERE public);
  END IF;
  RAISE NOTICE 'OK receipts, invoices, PDFs and project files are in private buckets (signed URLs only)';
END $$;

INSERT INTO auth.users (id, email) VALUES
  ('eeeeeeee-0000-4000-8000-000000000001', 'owner@test.local'),
  ('eeeeeeee-0000-4000-8000-000000000002', 'client@test.local');
INSERT INTO public.app_owners (user_id, email) VALUES ('eeeeeeee-0000-4000-8000-000000000001', 'owner@test.local');
INSERT INTO public.clients (id, user_id, name) VALUES ('eeeeeeee-1000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000002', 'Private client');
INSERT INTO public.projects (id, user_id, name) VALUES ('eeeeeeee-2000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000002', 'Private object');
INSERT INTO public.expense_documents (user_id, vendor_name, total_amount) VALUES ('eeeeeeee-0000-4000-8000-000000000002', 'Shop', 12.5);
INSERT INTO public.ai_usage (owner_id, mode, model, status) VALUES ('eeeeeeee-0000-4000-8000-000000000002', 'calculator', 'gpt-6-luna', 'ok');
INSERT INTO storage.objects (bucket_id, name, owner_id, metadata) VALUES
  ('scanned-documents', 'eeeeeeee-0000-4000-8000-000000000002/r.jpg', 'eeeeeeee-0000-4000-8000-000000000002', '{"size": 1}'),
  ('project-files', 'eeeeeeee-0000-4000-8000-000000000002/p/a.jpg', 'eeeeeeee-0000-4000-8000-000000000002', '{"size": 1}');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'eeeeeeee-0000-4000-8000-000000000001', true);
DO $$ DECLARE seen text := ''; BEGIN
  IF NOT public.is_app_owner() THEN RAISE EXCEPTION 'test setup: not owner'; END IF;
  IF (SELECT count(*) FROM public.clients) > 0 THEN seen := seen || ' clients'; END IF;
  IF (SELECT count(*) FROM public.projects) > 0 THEN seen := seen || ' projects'; END IF;
  IF (SELECT count(*) FROM public.expense_documents) > 0 THEN seen := seen || ' expense_documents'; END IF;
  IF (SELECT count(*) FROM public.ai_usage) > 0 THEN seen := seen || ' ai_usage'; END IF;
  IF (SELECT count(*) FROM storage.objects) > 0 THEN seen := seen || ' files'; END IF;
  IF seen <> '' THEN RAISE EXCEPTION 'app owner can read client data:%', seen; END IF;
  RAISE NOTICE 'OK the app owner sees no client objects, clients, receipts, AI history or files';
END $$;
RESET ROLE;

-- account deletion (delete-account removes files, then the auth user): nothing about the person remains
DO $$ DECLARE bad text; BEGIN
  SELECT string_agg(format('%s.%s', c.conrelid::regclass, a.attname), ' ') INTO bad
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
   WHERE c.contype = 'f' AND c.confrelid = 'auth.users'::regclass AND c.confdeltype NOT IN ('c', 'n');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'references to users that would block account deletion: %', bad; END IF;
  RAISE NOTICE 'OK every reference to a user is ON DELETE CASCADE or SET NULL (deletion never blocked)';
END $$;
DELETE FROM auth.users WHERE id = 'eeeeeeee-0000-4000-8000-000000000002';
DO $$ DECLARE r record; left_over text := ''; n bigint; BEGIN
  FOR r IN SELECT c.table_name, c.column_name FROM information_schema.columns c
            JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
           WHERE c.table_schema = 'public' AND c.column_name IN ('user_id', 'owner_id') LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = %L', r.table_name, r.column_name, 'eeeeeeee-0000-4000-8000-000000000002') INTO n;
    IF n > 0 THEN left_over := left_over || format(' %s(%s)', r.table_name, n); END IF;
  END LOOP;
  IF left_over <> '' THEN RAISE EXCEPTION 'rows left after account deletion:%', left_over; END IF;
  RAISE NOTICE 'OK deleting the account removes the person''s rows from every table';
END $$;
ROLLBACK;
