// Same rules as the server (supabase/functions/_shared/billing/billing.ts) — one implementation.
export {
  hasProAccess,
  canStartCheckout,
  PRO_PRICE_EUR_CENTS,
  SELLING_PLAN,
} from '../../../supabase/functions/_shared/billing/billing';

/** i18n key for the plan name (src/i18n/ui.ts). */
export function planLabelKey(plan: string | null | undefined): string {
  if (plan === 'pro') return 'planPro';
  if (plan === 'yearly') return 'planYearly';
  if (plan === 'monthly') return 'planMonthly';
  return 'subTrial';
}

const BILLING_ERRORS: Record<string, string> = {
  stripe_not_configured: 'errNotConnected',
  live_mode_not_approved: 'errNotConnected',
  price_not_configured: 'errNotConnected',
  site_url_not_configured: 'errNotConnected',
  already_subscribed: 'errAlreadySubscribed',
  no_customer: 'errNoCustomer',
  unauthorized: 'errLogin',
  stripe_error: 'errStripe',
};
/** i18n key for a billing function error code. */
export function billingErrorKey(code: string | undefined): string {
  return (code && BILLING_ERRORS[code]) || 'errGeneric';
}
