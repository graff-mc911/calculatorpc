import type { ReactNode } from 'react';
import { MaistroLogo } from '../../components/MaistroLogo';

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-5 py-8" style={{ background: 'var(--m-bg)' }}>
      <div className="w-full max-w-[400px] flex flex-col">
        <div className="flex justify-center mb-8">
          <MaistroLogo size={44} />
        </div>
        <h1 className="text-[24px] font-bold mb-1" style={{ color: 'var(--m-text)' }}>
          {title}
        </h1>
        {subtitle ? <p className="text-[14px] mb-5" style={{ color: 'var(--m-muted)' }}>{subtitle}</p> : <div className="mb-5" />}
        {children}
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.37 12.73c-.03-2.6 2.13-3.85 2.23-3.91-1.21-1.78-3.1-2.02-3.77-2.05-1.6-.16-3.13.94-3.94.94-.82 0-2.07-.92-3.4-.9-1.75.03-3.36 1.02-4.26 2.58-1.82 3.15-.47 7.81 1.3 10.37.87 1.25 1.9 2.65 3.25 2.6 1.31-.05 1.8-.84 3.38-.84 1.57 0 2.02.84 3.4.82 1.4-.03 2.29-1.27 3.15-2.53.99-1.45 1.4-2.86 1.42-2.93-.03-.01-2.73-1.05-2.76-4.15zM13.78 5.1c.72-.87 1.2-2.08 1.07-3.29-1.03.04-2.29.69-3.03 1.56-.66.77-1.24 2-1.09 3.18 1.15.09 2.33-.59 3.05-1.45z" />
    </svg>
  );
}

export function OAuthButtons({ onPick, disabled }: { onPick: (p: 'google' | 'apple') => void; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <button type="button" className="m-btn" disabled={disabled} onClick={() => onPick('google')}>
        <GoogleIcon /> Продовжити з Google
      </button>
      <button type="button" className="m-btn" disabled={disabled} onClick={() => onPick('apple')}>
        <AppleIcon /> Продовжити з Apple
      </button>
    </div>
  );
}

export function Divider({ label = 'або' }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 my-4 text-[12px]" style={{ color: 'var(--m-muted)' }}>
      <span className="flex-1 h-px" style={{ background: 'var(--m-line)' }} />
      {label}
      <span className="flex-1 h-px" style={{ background: 'var(--m-line)' }} />
    </div>
  );
}
