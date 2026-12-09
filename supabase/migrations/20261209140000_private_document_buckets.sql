-- Sites stage 8 (privacy). 1) Receipt scans and uploaded invoices stop being reachable by public URL.
-- The app already opens these files through short-lived signed URLs (src/lib/signedUrl.ts,
-- PRIVATE_FILE_BUCKETS), and every stored file lives under "<user id>/…", which the existing
-- per-owner read policies allow. Nothing is moved or deleted.
-- BEFORE applying to production run the check in DEPLOYMENT.md ("Private buckets"): files whose first
-- folder is not their owner's id would become unreadable for that owner.
-- company-logos stays public on purpose: logos are printed on documents sent to clients.
UPDATE storage.buckets SET public = false
 WHERE id IN ('scanned-documents', 'uploaded-invoices', 'invoice-pdfs') AND public;

-- Account deletion must never be blocked. contact_messages.author_id referenced users without an ON DELETE
-- rule: deleting an account that wrote a message outside its own threads (the support owner's replies)
-- failed. Keep the message for the other person, forget who wrote it (author_role still says 'owner').
ALTER TABLE public.contact_messages ALTER COLUMN author_id DROP NOT NULL;
DO $$
DECLARE fk text;
BEGIN
  SELECT conname INTO fk FROM pg_constraint
   WHERE conrelid = 'public.contact_messages'::regclass AND contype = 'f' AND confrelid = 'auth.users'::regclass AND confdeltype = 'a';
  IF fk IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.contact_messages DROP CONSTRAINT %I', fk);
    ALTER TABLE public.contact_messages
      ADD CONSTRAINT contact_messages_author_id_fkey FOREIGN KEY (author_id) REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
END $$;
