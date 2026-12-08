-- Whole-schema rules (DATABASE.md): every public table has RLS and a primary key;
-- user-data tables carry created_at/updated_at; soft-delete set is exactly as documented.
\set ON_ERROR_STOP 1
DO $$
DECLARE r record; bad text := '';
  -- append-only logs and reference/catalog tables: no updated_at by design
  no_updated text[] := ARRAY['activity_log','ai_usage','project_status_history','chat_messages','chat_rooms',
    'contact_messages','contact_threads','app_owners','price_countries','material_suppliers','work_materials',
    'suppliers','expense_document_items'];
  soft_delete text[] := ARRAY['projects','clients','calendar_events','project_files','expense_documents'];
BEGIN
  FOR r IN SELECT c.relname, c.relrowsecurity,
                  EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p') AS has_pk
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r' LOOP
    IF NOT r.relrowsecurity THEN bad := bad || ' no-RLS:' || r.relname; END IF;
    IF NOT r.has_pk THEN bad := bad || ' no-PK:' || r.relname; END IF;
    IF NOT (r.relname = ANY (no_updated)) AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.relname AND column_name = 'updated_at')
    THEN bad := bad || ' no-updated_at:' || r.relname; END IF;
  END LOOP;
  IF bad <> '' THEN RAISE EXCEPTION 'schema conventions broken:%', bad; END IF;
  RAISE NOTICE 'OK every table: RLS on, primary key, updated_at (except documented logs/catalogs)';

  SELECT string_agg(table_name, ',' ORDER BY table_name) INTO bad FROM information_schema.columns
   WHERE table_schema = 'public' AND column_name = 'deleted_at';
  IF bad IS DISTINCT FROM (SELECT string_agg(x, ',' ORDER BY x) FROM unnest(soft_delete) x) THEN
    RAISE EXCEPTION 'soft-delete tables differ from DATABASE.md: %', bad;
  END IF;
  RAISE NOTICE 'OK soft-delete (deleted_at) exactly on: %', bad;

  SELECT string_agg(table_name || '.' || column_name, ',') INTO bad FROM information_schema.columns
   WHERE table_schema = 'public' AND column_name = 'id' AND data_type NOT IN ('uuid')
     AND table_name NOT IN ('activity_log', 'stripe_events');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'non-uuid ids: %', bad; END IF;
  RAISE NOTICE 'OK all id columns are UUID (activity_log: bigint identity; stripe_events: Stripe evt_ id)';

  SELECT string_agg(p.proname, ',') INTO bad FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef
     AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'SECURITY DEFINER without search_path: %', bad; END IF;
  RAISE NOTICE 'OK every SECURITY DEFINER function pins search_path';
END $$;
