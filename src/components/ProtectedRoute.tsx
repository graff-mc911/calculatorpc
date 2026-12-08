import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { needsMfaStep } from '../features/auth/authApi';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

type State = 'loading' | 'in' | 'out' | 'mfa';

/** Requires a session; if the user enabled 2FA, also requires the second factor (AAL2). */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const [state, setState] = useState<State>('loading');

  useEffect(() => {
    let alive = true;
    const evaluate = async (hasSession: boolean) => {
      if (!hasSession) return alive && setState('out');
      const mfa = await needsMfaStep();
      if (alive) setState(mfa ? 'mfa' : 'in');
    };

    void supabase.auth.getSession().then(({ data }) => evaluate(!!data.session));
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      void evaluate(!!session);
    });

    return () => {
      alive = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  if (state === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--m-bg)' }}>
        <div className="text-xl" style={{ color: 'var(--m-muted)' }}>Завантаження…</div>
      </div>
    );
  }

  if (state !== 'in') return <Navigate to="/login" replace />;

  return <>{children}</>;
};
