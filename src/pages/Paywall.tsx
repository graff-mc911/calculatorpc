import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Crown, Loader2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { billingErrorText, canStartCheckout, hasProAccess, planLabel } from '../core/billing/access';

type Subscription = {
  status: string | null;
  plan: string | null;
  trial_end: string | null;
  cancel_at_period_end?: boolean | null;
  current_period_end?: string | null;
  stripe_subscription_id?: string | null;
  stripe_customer_id?: string | null;
};

const FEATURES = [
  'Калькулятор робіт і матеріалів з AI',
  "Об'єкти, клієнти, календар",
  'Розпізнавання чеків без дублікатів',
  'Фінанси: дохід, витрати, ПДВ, податки',
  'Рахунки, акти, звіти PDF / Excel / ZIP',
  'Фото з розміткою та схемами',
  'Архів і резервна копія',
  'Синхронізація між пристроями',
];

const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleDateString('uk-UA') : null);

async function callBilling(fn: 'create-checkout-session' | 'billing-portal', body: object): Promise<string> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('unauthorized');
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || typeof json?.url !== 'string') throw new Error(json?.error || 'unknown');
  return json.url;
}

export const Paywall: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returned = params.get('billing');
  const [busy, setBusy] = React.useState<'checkout' | 'portal' | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const { data: session } = useQuery({
    queryKey: ['session'],
    queryFn: async () => (await supabase.auth.getSession()).data.session,
  });

  const { data: sub, isLoading } = useQuery<Subscription | null>({
    queryKey: ['subscription', session?.user?.id],
    enabled: !!session?.user?.id,
    // after Stripe redirects back, the webhook may land a few seconds later → poll briefly
    refetchInterval: (q) => (returned === 'success' && !(q.state.data as Subscription | null)?.stripe_subscription_id ? 2000 : false),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('subscriptions')
        .select('status, plan, trial_end, cancel_at_period_end, current_period_end, stripe_subscription_id, stripe_customer_id')
        .eq('user_id', session!.user.id)
        .maybeSingle();
      if (error) throw error;
      return data as Subscription | null;
    },
  });

  const access = hasProAccess(sub ?? null);
  const paying = !!sub?.stripe_subscription_id && access;
  const inAppTrial = access && !sub?.stripe_subscription_id;
  const mayCheckout = canStartCheckout(sub ?? null);

  const go = async (kind: 'checkout' | 'portal') => {
    setError(null);
    setBusy(kind);
    try {
      const url = await callBilling(kind === 'checkout' ? 'create-checkout-session' : 'billing-portal', kind === 'checkout' ? { plan: 'pro' } : {});
      window.location.assign(url);
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (code === 'unauthorized') navigate('/login');
      setError(billingErrorText(code));
      setBusy(null);
    }
  };

  const card = { background: 'var(--m-card)', border: '1px solid var(--m-line)' } as const;

  return (
    <div className="cpc-page flex flex-col gap-3 pb-8 max-w-xl mx-auto">
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Назад"
          className="w-11 h-11 flex items-center justify-center rounded-xl border-0 cursor-pointer"
          style={{ background: 'var(--m-card)', color: 'var(--m-text)' }}
        >
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[22px] font-bold" style={{ color: 'var(--m-text)' }}>
          MAISTRO PRO
        </h1>
      </div>

      {returned === 'success' && (
        <div role="status" className="rounded-2xl p-4 text-[14px]" style={{ ...card, borderColor: 'var(--m-success)', color: 'var(--m-text)' }}>
          {paying ? 'Оплату підтверджено. Дякуємо!' : 'Оплату прийнято. Підтверджуємо підписку…'}
        </div>
      )}
      {returned === 'cancelled' && (
        <div role="status" className="rounded-2xl p-4 text-[14px] cpc-muted" style={card}>
          Оплату скасовано — з вас нічого не списано.
        </div>
      )}

      <section className="rounded-2xl p-5" style={{ ...card, borderColor: 'var(--m-accent)' }} aria-label="Тариф">
        <div className="flex items-center gap-3 mb-3">
          <Crown size={26} style={{ color: 'var(--m-accent)' }} />
          <div>
            <b className="block text-[16px]" style={{ color: 'var(--m-text)' }}>MAISTRO PRO</b>
            <span className="text-[13px] cpc-muted">Усе для роботи майстра в одному застосунку</span>
          </div>
        </div>
        <p className="text-[34px] font-bold leading-none mb-1" style={{ color: 'var(--m-text)' }} data-testid="price">
          10 €<span className="text-[16px] font-normal cpc-muted"> / місяць</span>
        </p>
        <p className="text-[12px] cpc-muted mb-4">Скасувати можна будь-коли. Оплата через Stripe.</p>
        <ul className="flex flex-col gap-2 mb-5">
          {FEATURES.map((f) => (
            <li key={f} className="flex items-center gap-2 text-[14px]" style={{ color: 'var(--m-text)' }}>
              <Check size={16} style={{ color: 'var(--m-success)' }} /> {f}
            </li>
          ))}
        </ul>

        {isLoading ? (
          <p className="flex items-center gap-2 text-[14px] cpc-muted">
            <Loader2 size={16} className="animate-spin" /> Перевіряємо підписку…
          </p>
        ) : paying ? (
          <div className="flex flex-col gap-2" data-testid="sub-status">
            <p className="text-[14px]" style={{ color: 'var(--m-text)' }}>
              <b style={{ color: 'var(--m-success)' }}>Підписка активна</b> · {planLabel(sub?.plan)}
            </p>
            {sub?.status === 'past_due' && (
              <p className="text-[13px]" style={{ color: 'var(--m-danger)' }}>Не вдалося списати оплату — оновіть картку.</p>
            )}
            {sub?.current_period_end && (
              <p className="text-[13px] cpc-muted">
                {sub.cancel_at_period_end ? 'Діє до' : 'Наступна оплата'} {fmtDate(sub.current_period_end)}
              </p>
            )}
            <button type="button" className="m-btn" disabled={busy !== null} onClick={() => go('portal')}>
              {busy === 'portal' && <Loader2 size={16} className="animate-spin" />} Керувати підпискою
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2" data-testid="sub-status">
            {inAppTrial && (
              <p className="text-[13px] cpc-muted">
                Пробний період до {fmtDate(sub?.trial_end)}. Якщо оформите зараз — перша оплата після його завершення.
              </p>
            )}
            {!access && sub?.status && sub.status !== 'incomplete' && (
              <p className="text-[13px] cpc-muted">Доступ PRO неактивний.</p>
            )}
            <button
              type="button"
              className="m-btn m-btn--accent"
              disabled={busy !== null || !mayCheckout}
              onClick={() => go('checkout')}
            >
              {busy === 'checkout' && <Loader2 size={16} className="animate-spin" />} Оформити PRO за 10 €/міс
            </button>
            {sub?.stripe_customer_id && (
              <button type="button" className="m-btn" disabled={busy !== null} onClick={() => go('portal')}>
                Рахунки та картка
              </button>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 text-[13px]" style={{ color: 'var(--m-danger)' }}>
            {error}
          </p>
        )}
      </section>
    </div>
  );
};
