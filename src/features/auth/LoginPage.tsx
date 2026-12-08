import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { AuthLayout, Divider, OAuthButtons } from './AuthLayout';
import { listVerifiedTotp, needsMfaStep, signInWithPassword, signInWithProvider, signOut, verifyTotp } from './authApi';
import { authErrorMessage, validateEmail, validateTotpCode } from './validation';

export default function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'password' | 'mfa'>('password');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const afterSignIn = async () => {
    if (await needsMfaStep()) setStep('mfa');
    else navigate('/', { replace: true });
  };

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) await afterSignIn();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const emailErr = validateEmail(email);
    if (emailErr) return setError(emailErr);
    if (!password) return setError('Введіть пароль');
    setBusy(true);
    try {
      await signInWithPassword(email, password);
      await afterSignIn();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const codeErr = validateTotpCode(code);
    if (codeErr) return setError(codeErr);
    setBusy(true);
    try {
      const [factor] = await listVerifiedTotp();
      if (!factor) throw new Error('no factor');
      await verifyTotp(factor.id, code);
      navigate('/', { replace: true });
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const oauth = async (p: 'google' | 'apple') => {
    setError('');
    setBusy(true);
    try {
      await signInWithProvider(p); // browser leaves the page on success
    } catch (err) {
      setError(authErrorMessage(err));
      setBusy(false);
    }
  };

  if (step === 'mfa') {
    return (
      <AuthLayout title="Код підтвердження" subtitle="Введіть 6-значний код із застосунку-автентифікатора">
        <form onSubmit={submitCode} className="flex flex-col gap-3">
          {error ? <div className="m-alert" role="alert">{error}</div> : null}
          <input
            className="m-input text-center tracking-[0.4em] text-[22px]"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            aria-label="Код"
            autoFocus
          />
          <button type="submit" className="m-btn m-btn--accent" disabled={busy}>
            {busy ? 'Перевірка…' : 'Підтвердити'}
          </button>
          <button
            type="button"
            className="m-btn"
            onClick={() => void signOut('local').then(() => setStep('password'))}
          >
            Скасувати
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Вхід" subtitle="Розрахунки, об’єкти та фінанси в одному місці">
      {params.get('confirmed') ? (
        <div className="m-alert m-alert--ok mb-3">Email підтверджено. Увійдіть.</div>
      ) : null}
      {params.get('reset') ? <div className="m-alert m-alert--ok mb-3">Пароль змінено. Увійдіть.</div> : null}
      <form onSubmit={submitPassword} className="flex flex-col gap-3" autoComplete="on" noValidate>
        {error ? <div className="m-alert" role="alert">{error}</div> : null}
        <input
          className="m-input"
          type="email"
          name="email"
          autoComplete="username"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="Email"
        />
        <input
          className="m-input"
          type="password"
          name="password"
          autoComplete="current-password"
          placeholder="Пароль"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-label="Пароль"
        />
        <div className="text-right -mt-1">
          <Link to="/forgot-password" className="text-[13px] no-underline" style={{ color: 'var(--m-accent)' }}>
            Забули пароль?
          </Link>
        </div>
        <button type="submit" className="m-btn m-btn--accent" disabled={busy}>
          {busy ? 'Вхід…' : 'Увійти'}
        </button>
      </form>
      <Divider />
      <OAuthButtons onPick={(p) => void oauth(p)} disabled={busy} />
      <p className="mt-6 text-[14px] text-center" style={{ color: 'var(--m-muted)' }}>
        Немає акаунта?{' '}
        <Link to="/signup" className="no-underline font-semibold" style={{ color: 'var(--m-accent)' }}>
          Зареєструватися
        </Link>
      </p>
    </AuthLayout>
  );
}
