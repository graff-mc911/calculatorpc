-- Simulates production before stage 14: the three hand-made tables exist with fewer columns,
-- no RLS, one row of real-looking data each. Applied BEFORE all migrations by run-drift.sh.
INSERT INTO auth.users (id, email) VALUES ('dddddddd-0000-4000-8000-00000000000d', 'legacy@test.local');
CREATE TABLE public.company_profile (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  company_name text, address text, phone text, email text, iban text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.expense_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  vendor_name text, document_date date, total_amount numeric, currency text,
  original_file_url text, created_at timestamptz DEFAULT now()
);
CREATE TABLE public.expense_document_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_document_id uuid REFERENCES public.expense_documents(id) ON DELETE CASCADE,
  description text
);
INSERT INTO public.company_profile (user_id, company_name, iban) VALUES ('dddddddd-0000-4000-8000-00000000000d', 'Legacy GmbH', 'DE89LEGACY');
INSERT INTO public.expense_documents (id, user_id, vendor_name, document_date, total_amount, currency)
  VALUES ('dddd0000-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-00000000000d', 'OBI', '2026-03-01', 19.99, 'EUR');
INSERT INTO public.expense_document_items (expense_document_id, description) VALUES ('dddd0000-0000-4000-8000-0000000000e1', 'Шурупи');
