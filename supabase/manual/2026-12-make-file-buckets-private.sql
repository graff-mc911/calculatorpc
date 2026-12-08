/*
  MANUAL — apply to production ONLY after the owner approves (changes production storage).
  Not in supabase/migrations on purpose: `supabase db push` must not run it automatically.

  What it does: scanned-documents and uploaded-invoices become private buckets. Files stay where
  they are; nothing is deleted. Storage policies already limit every object to its owner folder
  (<user_id>/...), so after this the old public links stop working for strangers, and the app
  (from stage 15) opens files through 10-minute signed URLs (src/lib/signedUrl.ts).

  Before: deploy the stage-15 app version (it works with public AND private buckets).
  Check after: open a receipt photo and an uploaded invoice PDF in the app — they must display;
  open the old public URL in a private window — it must return 400/404.

  Rollback (instant, no data impact):
    UPDATE storage.buckets SET public = true WHERE id IN ('scanned-documents', 'uploaded-invoices');
*/
UPDATE storage.buckets SET public = false WHERE id IN ('scanned-documents', 'uploaded-invoices');
