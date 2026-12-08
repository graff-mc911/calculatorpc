-- Stage 16: webhook idempotency + nobody but the server touches billing state.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users (id, email) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test.local');
SET LOCAL ROLE service_role;
DO $$ BEGIN
  IF NOT public.maistro_claim_stripe_event('evt_1', 'invoice.paid') THEN RAISE EXCEPTION 'first claim refused'; END IF;
  IF public.maistro_claim_stripe_event('evt_1', 'invoice.paid') THEN RAISE EXCEPTION 'concurrent duplicate claimed'; END IF;
  PERFORM public.maistro_finish_stripe_event('evt_1', true);
  IF public.maistro_claim_stripe_event('evt_1', 'invoice.paid') THEN RAISE EXCEPTION 'processed event claimed again'; END IF;
  RAISE NOTICE 'OK each event processed once (duplicate and redelivery ignored)';

  PERFORM public.maistro_claim_stripe_event('evt_2', 'invoice.paid');
  PERFORM public.maistro_finish_stripe_event('evt_2', false, 'db down');
  IF NOT public.maistro_claim_stripe_event('evt_2', 'invoice.paid') THEN RAISE EXCEPTION 'failed event not retried'; END IF;
  IF (SELECT attempts FROM public.stripe_events WHERE id = 'evt_2') <> 2 THEN RAISE EXCEPTION 'attempts not counted'; END IF;
  RAISE NOTICE 'OK failed event is processed again on Stripe retry';

  PERFORM public.maistro_claim_stripe_event('evt_3', 'x');
  UPDATE public.stripe_events SET updated_at = now() - interval '10 minutes' WHERE id = 'evt_3';
  IF NOT public.maistro_claim_stripe_event('evt_3', 'x') THEN RAISE EXCEPTION 'stuck event never reclaimed'; END IF;
  RAISE NOTICE 'OK attempt that crashed mid-way is reclaimed after 5 min';

  BEGIN
    PERFORM public.maistro_claim_stripe_event('not-an-event', 'x');
    RAISE EXCEPTION 'bad id accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'OK only evt_* ids accepted'; END;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
DO $$ BEGIN
  BEGIN
    PERFORM public.maistro_claim_stripe_event('evt_9', 'x');
    RAISE EXCEPTION 'user can claim events';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM count(*) FROM public.stripe_events;
    RAISE EXCEPTION 'user can read stripe_events';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'OK users cannot read or forge webhook state';
  BEGIN
    INSERT INTO public.subscriptions (user_id, status, plan) VALUES (auth.uid(), 'active', 'pro');
    RAISE EXCEPTION 'user granted themselves PRO';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.subscriptions SET status = 'active', plan = 'pro';
  IF EXISTS (SELECT 1 FROM public.subscriptions WHERE status = 'active') THEN RAISE EXCEPTION 'user activated own subscription'; END IF;
  RAISE NOTICE 'OK user cannot give themselves PRO (insert or update)';
  IF (SELECT status FROM public.subscriptions) <> 'trialing' THEN RAISE EXCEPTION 'new user has no trial row'; END IF;
  RAISE NOTICE 'OK new user gets the trial row and can read it';
END $$;
ROLLBACK;
