-- Sites stage 7: RLS policies that call auth.uid() directly re-evaluate it for every row. Wrapped as
-- (SELECT auth.uid()) Postgres evaluates it once per query (Supabase linter rule "auth_rls_initplan").
-- Same conditions, same access: ALTER POLICY only rewrites the expression, no policy is dropped.
-- Checked by db-test/tests/110_scaling.sql; user isolation by 070_two_user_isolation.sql.
DO $$
DECLARE
  p record;
  fix_using text;
  fix_check text;
  bare constant text := '(?<!SELECT )auth\.uid\(\)';
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check FROM pg_policies
     WHERE schemaname = 'public'
       AND (coalesce(qual, '') ~ bare OR coalesce(with_check, '') ~ bare)
  LOOP
    fix_using := CASE WHEN p.qual ~ bare THEN regexp_replace(p.qual, bare, '(SELECT auth.uid())', 'g') END;
    fix_check := CASE WHEN p.with_check ~ bare THEN regexp_replace(p.with_check, bare, '(SELECT auth.uid())', 'g') END;
    IF fix_using IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING (%s)', p.policyname, p.schemaname, p.tablename, fix_using);
    END IF;
    IF fix_check IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I WITH CHECK (%s)', p.policyname, p.schemaname, p.tablename, fix_check);
    END IF;
  END LOOP;
END $$;
