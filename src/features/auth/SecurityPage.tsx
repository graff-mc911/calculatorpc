import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Factor } from '@supabase/supabase-js';
import { ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import {
  deleteAccount,
  listVerifiedTotp,
  removeTotp,
  signOut,
  startTotpEnrollment,
  verifyTotp,
} from './authApi';
import { authErrorMessage, validateTotpCode } from './validation';

type Enroll = { factorId: string; qrSvg: string; secret: string };

const DELETE_ERRORS: Record<string, string> = {
  reauth_required: 'З міркувань безпеки увійдіть ще раз і повторіть видалення протягом 15 хвилин.',
  active_subscription: 'Спочатку скасуйте активну підписку.',
  unavailable: 'Сервіс видалення ще не розгорнуто. Напишіть нам через «Зв’язатися з нами».',
  failed: 'Не вдалося видалити акаунт. Спробуйте пізніше.',
};

export default function SecurityPage() {
  const navigate = useNavigate();
  const [factors, setFactors] = useState<Factor[]>([]);
  const [enroll, setEnroll] = useState<Enroll | null>(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const refresh = async () => {
    try {
      setFactors(await listVerifiedTotp());
    } catch (e) {
      setMsg({ ok: false, text: authErrorMessage(e) });
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setMsg(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setMsg({ ok: false, text: authErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const confirmEnroll = (e: FormEvent) => {
    e.preventDefault();
    const err = validateTotpCode(code);
    if (err) return setMsg({ ok: false, text: err });
    void run(async () => {
      await verifyTotp(enroll!.factorId, code);
      setEnroll(null);
      setCode('');
      await refresh();
      setMsg({ ok: true, text: 'Двофакторний вхід увімкнено' });
    });
  };

  const doDelete = () =>
    void (async () => {
      setMsg(null);
      setBusy(true);
      try {
        await deleteAccount();
        navigate('/login', { replace: true });
      } catch (e) {
        const key = e instanceof Error ? e.message : 'failed';
        setMsg({ ok: false, text: DELETE_ERRORS[key] || DELETE_ERRORS.failed });
      } finally {
        setBusy(false);
      }
    })();

  return (
    <div className="cpc-page flex flex-col gap-3 pb-6">
      <h1 className="text-[22px] font-bold pt-1" style={{ color: 'var(--m-text)' }}>
        Безпека
      </h1>
      {msg ? <div className={`m-alert ${msg.ok ? 'm-alert--ok' : ''}`} role="status">{msg.text}</div> : null}

      <section className="m-hero flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck size={22} style={{ color: 'var(--m-accent)' }} />
          <b style={{ color: 'var(--m-text)' }}>Двофакторний вхід (2FA)</b>
        </div>
        {factors.length ? (
          <>
            <p className="text-[14px]" style={{ color: 'var(--m-success)' }}>Увімкнено</p>
            {factors.map((f) => (
              <button key={f.id} type="button" className="m-btn m-btn--danger" disabled={busy} onClick={() => void run(async () => { await removeTotp(f.id); await refresh(); setMsg({ ok: true, text: '2FA вимкнено' }); })}>
                Вимкнути 2FA
              </button>
            ))}
          </>
        ) : enroll ? (
          <form onSubmit={confirmEnroll} className="flex flex-col gap-3">
            <p className="text-[14px]" style={{ color: 'var(--m-muted)' }}>
              Відскануйте QR-код у Google Authenticator, 1Password або аналогічному застосунку і введіть код.
            </p>
            <img src={enroll.qrSvg} alt="QR-код для 2FA" className="w-48 h-48 self-center rounded-lg bg-white p-2" />
            <code className="text-[12px] break-all text-center" style={{ color: 'var(--m-muted)' }}>{enroll.secret}</code>
            <input className="m-input text-center tracking-[0.4em] text-[20px]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Код" />
            <button type="submit" className="m-btn m-btn--accent" disabled={busy}>Підтвердити</button>
          </form>
        ) : (
          <button type="button" className="m-btn m-btn--accent" disabled={busy} onClick={() => void run(async () => setEnroll(await startTotpEnrollment()))}>
            Увімкнути 2FA
          </button>
        )}
      </section>

      <section className="m-hero flex flex-col gap-2">
        <div className="flex items-center gap-2 mb-1">
          <Smartphone size={22} style={{ color: 'var(--m-accent)' }} />
          <b style={{ color: 'var(--m-text)' }}>Сеанси</b>
        </div>
        <button type="button" className="m-btn" disabled={busy} onClick={() => void run(async () => { await signOut('others'); setMsg({ ok: true, text: 'Вихід на інших пристроях виконано' }); })}>
          Вийти на інших пристроях
        </button>
        <button type="button" className="m-btn" disabled={busy} onClick={() => void run(async () => { await signOut('global'); navigate('/login', { replace: true }); })}>
          Вийти з усіх пристроїв
        </button>
      </section>

      <section className="m-hero flex flex-col gap-2" style={{ borderColor: 'var(--m-danger)' }}>
        <div className="flex items-center gap-2 mb-1">
          <Trash2 size={22} style={{ color: 'var(--m-danger)' }} />
          <b style={{ color: 'var(--m-text)' }}>Видалити акаунт</b>
        </div>
        <p className="text-[13px]" style={{ color: 'var(--m-muted)' }}>
          Видаляє акаунт, об’єкти, фінанси, документи та фото назавжди. Експорт ваших даних — у розділі «Компанія та реквізити». Введіть ВИДАЛИТИ для підтвердження.
        </p>
        <input className="m-input" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="ВИДАЛИТИ" aria-label="Підтвердження видалення" />
        <button type="button" className="m-btn m-btn--danger" disabled={busy || confirmText.trim() !== 'ВИДАЛИТИ'} onClick={doDelete}>
          Видалити назавжди
        </button>
      </section>
    </div>
  );
}
