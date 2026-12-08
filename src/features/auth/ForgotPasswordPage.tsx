import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { requestPasswordReset } from './authApi';
import { authErrorMessage, validateEmail } from './validation';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const err = validateEmail(email);
    if (err) return setError(err);
    setBusy(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (e2) {
      setError(authErrorMessage(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Відновлення пароля" subtitle="Надішлемо посилання для встановлення нового пароля">
      {sent ? (
        // Same message whether or not the email exists (no account enumeration).
        <div className="m-alert m-alert--ok mb-3">Якщо акаунт з таким email існує, лист уже в дорозі.</div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
          {error ? <div className="m-alert" role="alert">{error}</div> : null}
          <input className="m-input" type="email" autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
          <button type="submit" className="m-btn m-btn--accent" disabled={busy}>
            {busy ? 'Надсилання…' : 'Надіслати посилання'}
          </button>
        </form>
      )}
      <Link to="/login" className="m-btn mt-3 no-underline">
        До входу
      </Link>
    </AuthLayout>
  );
}
