-- project_files + private storage: two users must not see or touch each other's files.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.local'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@test.local');
INSERT INTO public.projects (id, user_id, name) VALUES
  ('aaaa0000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-000000000001', 'A object'),
  ('bbbb0000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-000000000002', 'B object');

DO $$ BEGIN
  IF (SELECT public FROM storage.buckets WHERE id = 'project-files') THEN RAISE EXCEPTION 'bucket is public'; END IF;
  RAISE NOTICE 'OK project-files bucket is private';
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
INSERT INTO public.project_files (project_id, category, storage_path, mime_type, size_bytes)
VALUES ('aaaa0000-0000-4000-8000-00000000000a', 'photo', 'aaaaaaaa-0000-4000-8000-000000000001/p/1.jpg', 'image/jpeg', 1000);
INSERT INTO storage.objects (bucket_id, name) VALUES ('project-files', 'aaaaaaaa-0000-4000-8000-000000000001/p/1.jpg');

DO $$ BEGIN
  -- owner defaulted from JWT
  IF (SELECT owner_id FROM public.project_files LIMIT 1) <> auth.uid() THEN RAISE EXCEPTION 'owner not defaulted'; END IF;
  RAISE NOTICE 'OK owner_id defaults to auth.uid()';
  -- spoof owner on insert
  BEGIN
    INSERT INTO public.project_files (owner_id, category, storage_path, mime_type, size_bytes)
    VALUES ('bbbbbbbb-0000-4000-8000-000000000002', 'photo', 'bbbbbbbb-0000-4000-8000-000000000002/x.jpg', 'image/jpeg', 1);
    RAISE EXCEPTION 'owner spoof allowed';
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN RAISE NOTICE 'OK owner spoof on insert denied'; END;
  -- attach to foreign project (IDOR)
  BEGIN
    INSERT INTO public.project_files (project_id, category, storage_path, mime_type, size_bytes)
    VALUES ('bbbb0000-0000-4000-8000-00000000000b', 'photo', 'aaaaaaaa-0000-4000-8000-000000000001/y.jpg', 'image/jpeg', 1);
    RAISE EXCEPTION 'linking to foreign project allowed';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK cannot link file to another user''s object'; END;
  -- path outside own folder
  BEGIN
    INSERT INTO public.project_files (category, storage_path, mime_type, size_bytes)
    VALUES ('photo', 'bbbbbbbb-0000-4000-8000-000000000002/z.jpg', 'image/jpeg', 1);
    RAISE EXCEPTION 'foreign path allowed';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK path must be in own folder'; END;
  -- storage upload into someone else's folder
  BEGIN
    INSERT INTO storage.objects (bucket_id, name) VALUES ('project-files', 'bbbbbbbb-0000-4000-8000-000000000002/evil.jpg');
    RAISE EXCEPTION 'foreign storage upload allowed';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK storage upload into foreign folder denied'; END;
  -- oversize
  BEGIN
    INSERT INTO public.project_files (category, storage_path, mime_type, size_bytes)
    VALUES ('photo', 'aaaaaaaa-0000-4000-8000-000000000001/big.jpg', 'image/jpeg', 30000000);
    RAISE EXCEPTION 'oversize allowed';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK file > 20 MB rejected'; END;
END $$;

-- user B sees nothing of A, cannot update/delete it
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true);
DO $$
DECLARE n int;
BEGIN
  IF (SELECT count(*) FROM public.project_files) <> 0 THEN RAISE EXCEPTION 'B sees A rows'; END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'project-files') <> 0 THEN RAISE EXCEPTION 'B sees A objects'; END IF;
  UPDATE public.project_files SET note = 'hacked'; GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B updated A rows'; END IF;
  DELETE FROM public.project_files; GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B deleted A rows'; END IF;
  DELETE FROM storage.objects WHERE bucket_id = 'project-files'; GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'B deleted A objects'; END IF;
  RAISE NOTICE 'OK user B cannot read, update or delete A files';
END $$;

-- A: owner change is blocked; soft delete works
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
DO $$ BEGIN
  BEGIN
    UPDATE public.project_files SET owner_id = 'bbbbbbbb-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'owner change allowed';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK owner_id immutable'; END;
  UPDATE public.project_files SET deleted_at = now();
  IF (SELECT count(*) FROM public.project_files WHERE deleted_at IS NOT NULL) <> 1 THEN RAISE EXCEPTION 'soft delete failed'; END IF;
  RAISE NOTICE 'OK soft delete (trash) works';
END $$;

RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
DO $$ BEGIN
  BEGIN
    PERFORM count(*) FROM public.project_files;
    RAISE EXCEPTION 'anon can select';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK anon has no access'; END;
END $$;
ROLLBACK;
