-- Sites stage 7: indexes for foreign keys that had none (found by db-test/tests/110_scaling.sql).
-- Without them, every join, ON DELETE CASCADE/SET NULL and per-object lookup scans the whole table,
-- which is fine at 100 users and not at 1M. Additive only; IF NOT EXISTS makes re-runs safe.
-- On a large production table create them CONCURRENTLY by hand instead (see DATABASE.md).
CREATE INDEX IF NOT EXISTS invoice_items_invoice_idx ON public.invoice_items (invoice_id);
CREATE INDEX IF NOT EXISTS work_materials_material_idx ON public.work_materials (material_id);
CREATE INDEX IF NOT EXISTS material_suppliers_supplier_idx ON public.material_suppliers (supplier_id);
CREATE INDEX IF NOT EXISTS site_announcements_created_by_idx ON public.site_announcements (created_by);
CREATE INDEX IF NOT EXISTS contact_messages_author_idx ON public.contact_messages (author_id);
CREATE INDEX IF NOT EXISTS project_files_project_idx ON public.project_files (project_id);
CREATE INDEX IF NOT EXISTS projects_client_idx ON public.projects (client_id);
CREATE INDEX IF NOT EXISTS project_files_derived_from_idx ON public.project_files (derived_from);
CREATE INDEX IF NOT EXISTS app_config_updated_by_idx ON public.app_config (updated_by);
CREATE INDEX IF NOT EXISTS calendar_events_project_idx ON public.calendar_events (project_id);
CREATE INDEX IF NOT EXISTS project_status_history_owner_idx ON public.project_status_history (owner_id);
CREATE INDEX IF NOT EXISTS expense_documents_project_idx ON public.expense_documents (project_id);
