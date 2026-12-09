-- Sites stage 9: AI model prices live in app_config (owner-editable in «Економіка»), so a price change at
-- OpenAI needs no new release. $ per 1M tokens, checked 2026-12-09 (developers.openai.com/api/docs/pricing).
-- Models missing here fall back to the table in supabase/functions/_shared/ai/pricing.ts.
INSERT INTO public.app_config (key, value) VALUES
  ('ai_prices', '{"gpt-6-luna": {"input": 0.05, "output": 0.25}, "gpt-6.1-terra": {"input": 0.5, "output": 2.5}, "gpt-6.2-sol": {"input": 2.0, "output": 10.0}}')
ON CONFLICT (key) DO NOTHING;
