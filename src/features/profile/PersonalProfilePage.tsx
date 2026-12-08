import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { languages } from '../../lib/languages';
import { savePersonalProfile } from '../auth/authApi';
import {
  authErrorMessage,
  PROFESSION_LABELS_UK,
  PROFESSIONS,
  sanitizePersonalProfile,
  type PersonalProfile,
} from '../auth/validation';

const COUNTRIES = ['ES', 'UA', 'PL', 'DE', 'FR', 'IT', 'PT', 'GB', 'IE', 'NL', 'BE', 'AT', 'CH', 'CZ', 'SK', 'RO', 'LT', 'LV', 'EE', 'SE', 'NO', 'DK', 'FI', 'US', 'CA'];
const CURRENCIES = ['EUR', 'UAH', 'PLN', 'USD', 'GBP', 'CHF', 'CZK', 'RON', 'SEK', 'NOK', 'DKK', 'CAD'];

const EMPTY: PersonalProfile = { first_name: '', last_name: '', phone: '', country: '', currency: 'EUR', language: '', profession: '' };

/** Personal data (name, phone, country, currency, language, trade). Company details live in /settings. */
export default function PersonalProfilePage() {
  const qc = useQueryClient();
  const [form, setForm] = useState<PersonalProfile>(EMPTY);
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Partial<Record<keyof PersonalProfile, string>>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      const m = (data.user?.user_metadata || {}) as Partial<PersonalProfile> & { full_name?: string };
      const [fn = '', ...rest] = (m.full_name || '').split(' ');
      setEmail(data.user?.email || '');
      setForm({
        ...EMPTY,
        ...m,
        first_name: m.first_name ?? fn,
        last_name: m.last_name ?? rest.join(' '),
      } as PersonalProfile);
    });
  }, []);

  const country = (code: string) => {
    try {
      return new Intl.DisplayNames(['uk'], { type: 'region' }).of(code) || code;
    } catch {
      return code;
    }
  };

  const set = (k: keyof PersonalProfile) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = sanitizePersonalProfile(form);
    if (!res.ok) {
      setErrors(res.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await savePersonalProfile(res.value);
      await qc.invalidateQueries({ queryKey: ['session'] });
      setMsg({ ok: true, text: 'Збережено' });
    } catch (err) {
      setMsg({ ok: false, text: authErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const field = (k: keyof PersonalProfile, label: string, input: JSX.Element) => (
    <label className="block">
      <span className="m-label">{label}</span>
      {input}
      {errors[k] ? <span className="block text-[12px] mt-1" style={{ color: 'var(--m-danger)' }}>{errors[k]}</span> : null}
    </label>
  );

  return (
    <form onSubmit={submit} className="cpc-page flex flex-col gap-3 pb-6" noValidate>
      <h1 className="text-[22px] font-bold pt-1" style={{ color: 'var(--m-text)' }}>
        Особисті дані
      </h1>
      {msg ? <div className={`m-alert ${msg.ok ? 'm-alert--ok' : ''}`} role="status">{msg.text}</div> : null}
      <div className="grid grid-cols-2 gap-3">
        {field('first_name', 'Ім’я', <input className="m-input" autoComplete="given-name" value={form.first_name} onChange={set('first_name')} />)}
        {field('last_name', 'Прізвище', <input className="m-input" autoComplete="family-name" value={form.last_name} onChange={set('last_name')} />)}
      </div>
      <label className="block">
        <span className="m-label">Email</span>
        <input className="m-input" value={email} disabled aria-readonly="true" />
      </label>
      {field('phone', 'Телефон', <input className="m-input" type="tel" autoComplete="tel" placeholder="+34 600 000 000" value={form.phone} onChange={set('phone')} />)}
      {field('profession', 'Вид діяльності',
        <select className="m-input" value={form.profession} onChange={set('profession')}>
          <option value="">—</option>
          {PROFESSIONS.map((p) => <option key={p} value={p}>{PROFESSION_LABELS_UK[p]}</option>)}
        </select>)}
      {field('country', 'Країна',
        <select className="m-input" value={form.country} onChange={set('country')}>
          <option value="">—</option>
          {COUNTRIES.map((c) => <option key={c} value={c}>{country(c)}</option>)}
        </select>)}
      <div className="grid grid-cols-2 gap-3">
        {field('currency', 'Основна валюта',
          <select className="m-input" value={form.currency} onChange={set('currency')}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>)}
        {field('language', 'Мова документів',
          <select className="m-input" value={form.language} onChange={set('language')}>
            <option value="">—</option>
            {languages.map((l) => <option key={l.code} value={l.code}>{l.flag} {l.name}</option>)}
          </select>)}
      </div>
      <button type="submit" className="m-btn m-btn--accent mt-2" disabled={busy}>
        {busy ? 'Збереження…' : 'Зберегти'}
      </button>
    </form>
  );
}
