import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout, Divider, OAuthButtons } from './AuthLayout';
import { resendConfirmation, signInWithProvider, signUp } from './authApi';
import { authErrorMessage, validateEmail, validatePassword } from './validation';

export default function SignupPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const err =
      validateEmail(email) ||
      validatePassword(password) ||
      (password !== password2 ? 'Паролі не співпадають' : null) ||
      (!consent ? 'Потрібна згода з умовами та політикою конфіденційності' : null);
    if (err) return setError(err);
    setBusy(true);
    try {
      const res = await signUp(email, password, name.trim().slice(0, 160));
      // With email confirmation on, Supabase returns no session.
      if (res.session) window.location.assign('/');
      else setSent(true);
    } catch (e2) {
      setError(authErrorMessage(e2));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError('');
    try {
      await resendConfirmation(email);
      setResent(true);
    } catch (e2) {
      setError(authErrorMessage(e2));
    }
  };

  if (sent) {
    return (
      <AuthLayout title="Перевірте пошту" subtitle={`Ми надіслали посилання для підтвердження на ${email.trim()}`}>
        {error ? <div className="m-alert mb-3">{error}</div> : null}
        {resent ? <div className="m-alert m-alert--ok mb-3">Лист надіслано ще раз</div> : null}
        <button type="button" className="m-btn mb-2" onClick={() => void resend()}>
          Надіслати ще раз
        </button>
        <Link to="/login" className="m-btn m-btn--accent no-underline">
          До входу
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Реєстрація" subtitle="MAISTRO PRO — 10 € на місяць">
      <form onSubmit={submit} className="flex flex-col gap-3" autoComplete="on" noValidate>
        {error ? <div className="m-alert" role="alert">{error}</div> : null}
        <input className="m-input" name="name" autoComplete="name" placeholder="Ім’я та прізвище" value={name} onChange={(e) => setName(e.target.value)} aria-label="Ім’я та прізвище" />
        <input className="m-input" type="email" name="email" autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
        <input className="m-input" type="password" name="new-password" autoComplete="new-password" placeholder="Пароль (мін. 8, літера і цифра)" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Пароль" />
        <input className="m-input" type="password" name="confirm-password" autoComplete="new-password" placeholder="Повторіть пароль" value={password2} onChange={(e) => setPassword2(e.target.value)} aria-label="Повторіть пароль" />
        <label className="flex items-start gap-2 text-[13px]" style={{ color: 'var(--m-muted)' }}>
          <input type="checkbox" className="mt-0.5 w-5 h-5 shrink-0" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            Погоджуюсь з{' '}
            <Link to="/terms" style={{ color: 'var(--m-accent)' }}>умовами</Link> та{' '}
            <Link to="/privacy" style={{ color: 'var(--m-accent)' }}>політикою конфіденційності</Link>
          </span>
        </label>
        <button type="submit" className="m-btn m-btn--accent" disabled={busy}>
          {busy ? 'Створення…' : 'Створити акаунт'}
        </button>
      </form>
      <Divider />
      <OAuthButtons
        onPick={(p) =>
          void signInWithProvider(p).catch((e2) => setError(authErrorMessage(e2)))
        }
        disabled={busy}
      />
      <p className="mt-6 text-[14px] text-center" style={{ color: 'var(--m-muted)' }}>
        Вже є акаунт?{' '}
        <Link to="/login" className="no-underline font-semibold" style={{ color: 'var(--m-accent)' }}>
          Увійти
        </Link>
      </p>
    </AuthLayout>
  );
}
