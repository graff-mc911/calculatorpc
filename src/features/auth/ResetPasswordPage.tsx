import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { AuthLayout } from './AuthLayout';
import { signOut, updatePassword } from './authApi';
import { authErrorMessage, validatePassword } from './validation';

/** Landing page of the reset-password email link (Supabase opens it with a recovery session). */
export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || session) setReady(true);
    });
    void supabase.auth.getSession().then(({ data }) => setReady((r) => r || !!data.session));
    const t = window.setTimeout(() => setReady((r) => (r === null ? false : r)), 4000);
    return () => {
      sub.subscription.unsubscribe();
      window.clearTimeout(t);
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const err = validatePassword(password) || (password !== password2 ? 'Паролі не співпадають' : null);
    if (err) return setError(err);
    setBusy(true);
    try {
      await updatePassword(password);
      // Invalidate every other session that may have been compromised.
      await signOut('global');
      navigate('/login?reset=1', { replace: true });
    } catch (e2) {
      setError(authErrorMessage(e2));
    } finally {
      setBusy(false);
    }
  };

  if (ready === false) {
    return (
      <AuthLayout title="Посилання недійсне" subtitle="Посилання застаріло або вже використане">
        <Link to="/forgot-password" className="m-btn m-btn--accent no-underline">
          Надіслати нове
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Новий пароль">
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        {error ? <div className="m-alert" role="alert">{error}</div> : null}
        <input className="m-input" type="password" autoComplete="new-password" placeholder="Новий пароль" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Новий пароль" />
        <input className="m-input" type="password" autoComplete="new-password" placeholder="Повторіть пароль" value={password2} onChange={(e) => setPassword2(e.target.value)} aria-label="Повторіть пароль" />
        <button type="submit" className="m-btn m-btn--accent" disabled={busy || ready !== true}>
          {busy ? 'Збереження…' : 'Зберегти пароль'}
        </button>
      </form>
    </AuthLayout>
  );
}
