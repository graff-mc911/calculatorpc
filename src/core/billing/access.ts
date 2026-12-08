// Same rules as the server (supabase/functions/_shared/billing/billing.ts) — one implementation.
export {
  hasProAccess,
  canStartCheckout,
  PRO_PRICE_EUR_CENTS,
  SELLING_PLAN,
} from '../../../supabase/functions/_shared/billing/billing';

export function planLabel(plan: string | null | undefined): string {
  if (plan === 'pro') return 'MAISTRO PRO · 10 €/міс';
  if (plan === 'yearly') return 'Річний план (попередній тариф)';
  if (plan === 'monthly') return 'Місячний план (попередній тариф)';
  return 'Пробний період';
}

const BILLING_ERRORS: Record<string, string> = {
  stripe_not_configured: 'Оплата ще не підключена. Спробуйте пізніше.',
  live_mode_not_approved: 'Оплата ще не підключена. Спробуйте пізніше.',
  price_not_configured: 'Оплата ще не підключена. Спробуйте пізніше.',
  site_url_not_configured: 'Оплата ще не підключена. Спробуйте пізніше.',
  already_subscribed: 'Підписка вже активна — оновіть сторінку.',
  no_customer: 'Підписку ще не оформлено.',
  unauthorized: 'Увійдіть знову, щоб продовжити.',
  stripe_error: 'Платіжна система не відповіла. Спробуйте ще раз.',
};
export function billingErrorText(code: string | undefined): string {
  return (code && BILLING_ERRORS[code]) || 'Не вдалося відкрити оплату. Спробуйте ще раз.';
}
