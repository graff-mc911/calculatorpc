-- Stage 15: user B against user A across EVERY owner table (generic), IDOR links, storage folders.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.local'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@test.local');
INSERT INTO storage.buckets (id, name, public) VALUES ('scanned-documents', 'scanned-documents', false)
  ON CONFLICT (id) DO NOTHING;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
INSERT INTO public.clients (id, user_id, name) VALUES ('a0000000-0000-4000-8000-0000000000c1', auth.uid(), 'Client A');
INSERT INTO public.projects (id, user_id, name, client_id) VALUES ('a0000000-0000-4000-8000-0000000000b1', auth.uid(), 'Obj A', 'a0000000-0000-4000-8000-0000000000c1');
INSERT INTO public.invoices (id, user_id, client_id, project_id, client_name, total) VALUES
  ('a0000000-0000-4000-8000-0000000000a1', auth.uid(), 'a0000000-0000-4000-8000-0000000000c1', 'a0000000-0000-4000-8000-0000000000b1', 'Client A', 100);
INSERT INTO public.invoice_items (invoice_id, description, quantity, price, total) VALUES ('a0000000-0000-4000-8000-0000000000a1', 'Work', 1, 100, 100);
INSERT INTO public.invoice_payments (invoice_id, user_id, amount) VALUES ('a0000000-0000-4000-8000-0000000000a1', auth.uid(), 40);
INSERT INTO public.receipts (user_id, title, amount) VALUES (auth.uid(), 'R A', 10);
INSERT INTO public.project_expenses (project_id, user_id, title, amount) VALUES ('a0000000-0000-4000-8000-0000000000b1', auth.uid(), 'Cement', 12.5);
INSERT INTO public.project_prepayments (project_id, user_id, amount) VALUES ('a0000000-0000-4000-8000-0000000000b1', auth.uid(), 50);
INSERT INTO public.project_work_items (project_id, user_id, title, quantity, unit_price) VALUES ('a0000000-0000-4000-8000-0000000000b1', auth.uid(), 'Tiles', 3, 20);
INSERT INTO public.calendar_events (owner_id, project_id, title, event_date) VALUES (auth.uid(), 'a0000000-0000-4000-8000-0000000000b1', 'Visit', '2026-12-10');
INSERT INTO public.company_profile (user_id, company_name) VALUES (auth.uid(), 'Firma A');
INSERT INTO public.expense_documents (user_id, vendor_name, total_amount) VALUES (auth.uid(), 'OBI', 5);
INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('scanned-documents', 'aaaaaaaa-0000-4000-8000-000000000001/r.jpg', auth.uid());

RESET ROLE;
CREATE TEMP TABLE a_counts AS
SELECT c.table_name::text AS t, c.column_name::text AS col, 0::bigint AS n
FROM information_schema.columns c JOIN information_schema.tables tb USING (table_schema, table_name)
WHERE c.table_schema = 'public' AND tb.table_type = 'BASE TABLE' AND c.column_name IN ('user_id', 'owner_id')
  AND c.table_name NOT IN ('app_owners');
DO $$ DECLARE r record; cnt bigint; BEGIN
  FOR r IN SELECT * FROM a_counts LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = %L', r.t, r.col, 'aaaaaaaa-0000-4000-8000-000000000001') INTO cnt;
    UPDATE a_counts SET n = cnt WHERE a_counts.t = r.t AND a_counts.col = r.col;
  END LOOP;
  RAISE NOTICE 'OK seeded user A in % owner tables', (SELECT count(*) FROM a_counts WHERE a_counts.n > 0);
END $$;
GRANT SELECT ON a_counts TO authenticated, anon;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true);
DO $$ DECLARE r record; n bigint; leaks text := ''; BEGIN
  FOR r IN SELECT * FROM a_counts LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = %L', r.t, r.col, 'aaaaaaaa-0000-4000-8000-000000000001') INTO n;
    IF n > 0 THEN leaks := leaks || ' ' || r.t; END IF;
    BEGIN
      EXECUTE format('UPDATE public.%I SET %I = %I WHERE %I = %L', r.t, r.col, r.col, r.col, 'aaaaaaaa-0000-4000-8000-000000000001');
      EXECUTE format('DELETE FROM public.%I WHERE %I = %L', r.t, r.col, 'aaaaaaaa-0000-4000-8000-000000000001');
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  IF leaks <> '' THEN RAISE EXCEPTION 'B can read A rows in:%', leaks; END IF;
  RAISE NOTICE 'OK B reads 0 rows of A in all % owner tables', (SELECT count(*) FROM a_counts);
  IF (SELECT count(*) FROM public.invoice_items) <> 0 OR (SELECT count(*) FROM public.expense_document_items) <> 0 THEN
    RAISE EXCEPTION 'B sees A child rows';
  END IF;
  RAISE NOTICE 'OK B sees no child rows (invoice items, receipt items)';
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'scanned-documents') <> 0 THEN RAISE EXCEPTION 'B lists A scans'; END IF;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('scanned-documents', 'aaaaaaaa-0000-4000-8000-000000000001/evil.jpg', auth.uid());
    RAISE EXCEPTION 'B uploaded into A folder';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'OK B cannot list or upload into A storage folder';
END $$;

-- IDOR: B links own rows to A ids
DO $$ BEGIN
  BEGIN
    INSERT INTO public.invoices (user_id, client_id, client_name) VALUES (auth.uid(), 'a0000000-0000-4000-8000-0000000000c1', 'x');
    RAISE EXCEPTION 'invoice linked to A client';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK B cannot bill A client (IDOR)'; END;
  BEGIN
    INSERT INTO public.invoices (user_id, project_id, client_name) VALUES (auth.uid(), 'a0000000-0000-4000-8000-0000000000b1', 'x');
    RAISE EXCEPTION 'invoice linked to A object';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK B cannot attach invoice to A object (IDOR)'; END;
  BEGIN
    INSERT INTO public.projects (user_id, name, client_id) VALUES (auth.uid(), 'x', 'a0000000-0000-4000-8000-0000000000c1');
    RAISE EXCEPTION 'project linked to A client';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK B cannot use A client in object (IDOR)'; END;
  INSERT INTO public.clients (id, user_id, name) VALUES ('b0000000-0000-4000-8000-0000000000c2', auth.uid(), 'Client B');
  INSERT INTO public.invoices (id, user_id, client_id, client_name) VALUES ('b0000000-0000-4000-8000-0000000000a2', auth.uid(), 'b0000000-0000-4000-8000-0000000000c2', 'Client B');
  BEGIN
    UPDATE public.invoices SET project_id = 'a0000000-0000-4000-8000-0000000000b1' WHERE id = 'b0000000-0000-4000-8000-0000000000a2';
    RAISE EXCEPTION 'invoice re-linked to A object';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK B cannot re-link own invoice to A object'; END;
  BEGIN
    INSERT INTO public.invoice_payments (invoice_id, user_id, amount) VALUES ('a0000000-0000-4000-8000-0000000000a1', auth.uid(), 1);
    RAISE EXCEPTION 'payment on A invoice';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK B cannot add payment to A invoice'; END;
  BEGIN
    INSERT INTO public.calendar_events (owner_id, project_id, title, event_date) VALUES (auth.uid(), 'a0000000-0000-4000-8000-0000000000b1', 'x', '2026-12-10');
    RAISE EXCEPTION 'event on A object';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN RAISE NOTICE 'OK B cannot add event to A object'; END;
  -- own links still work
  INSERT INTO public.projects (user_id, name, client_id) VALUES (auth.uid(), 'Obj B', 'b0000000-0000-4000-8000-0000000000c2');
  RAISE NOTICE 'OK B links own client to own object';
END $$;

RESET ROLE;
DO $$ DECLARE r record; n bigint; BEGIN
  FOR r IN SELECT * FROM a_counts LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = %L', r.t, r.col, 'aaaaaaaa-0000-4000-8000-000000000001') INTO n;
    IF n <> r.n THEN RAISE EXCEPTION 'B changed/deleted A rows in % (% → %)', r.t, r.n, n; END IF;
  END LOOP;
  IF (SELECT total FROM public.invoices WHERE id = 'a0000000-0000-4000-8000-0000000000a1') <> 100 THEN RAISE EXCEPTION 'A invoice changed'; END IF;
  RAISE NOTICE 'OK all A rows intact after B update/delete attempts';
END $$;

-- anonymous visitor sees no user data at all
SET LOCAL ROLE anon;
DO $$ DECLARE r record; n bigint; BEGIN
  FOR r IN SELECT * FROM a_counts LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I', r.t) INTO n;
      IF n > 0 THEN RAISE EXCEPTION 'anon reads %', r.t; END IF;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  RAISE NOTICE 'OK anonymous visitor reads no user data';
END $$;
ROLLBACK;
