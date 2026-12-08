import type { Factor } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import type { PersonalProfile } from './validation';

const origin = () => window.location.origin;

export async function signInWithPassword(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  return data;
}

export async function signUp(email: string, password: string, fullName: string) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      emailRedirectTo: `${origin()}/login?confirmed=1`,
      data: fullName ? { full_name: fullName } : undefined,
    },
  });
  if (error) throw error;
  return data;
}

export async function resendConfirmation(email: string) {
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim(),
    options: { emailRedirectTo: `${origin()}/login?confirmed=1` },
  });
  if (error) throw error;
}

export async function signInWithProvider(provider: 'google' | 'apple') {
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${origin()}/` },
  });
  if (error) throw error;
}

export async function requestPasswordReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${origin()}/reset-password`,
  });
  if (error) throw error;
}

export async function updatePassword(password: string) {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

/** local = this device, others = every other device, global = everywhere. */
export async function signOut(scope: 'local' | 'others' | 'global' = 'local') {
  const { error } = await supabase.auth.signOut({ scope });
  if (error) throw error;
}

export async function savePersonalProfile(p: PersonalProfile) {
  const full_name = [p.first_name, p.last_name].filter(Boolean).join(' ');
  const { data, error } = await supabase.auth.updateUser({ data: { ...p, full_name } });
  if (error) throw error;
  return data.user;
}

// ---------- MFA (TOTP) ----------

export async function listVerifiedTotp(): Promise<Factor[]> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  return (data.totp || []).filter((f) => f.status === 'verified');
}

/** Returns true when the session must still pass a second factor. */
export async function needsMfaStep(): Promise<boolean> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) return false;
  return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}

export async function startTotpEnrollment() {
  // Remove half-finished enrollments so the user can retry cleanly.
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all || []) {
    if (f.factor_type === 'totp' && f.status === 'unverified') {
      await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `MAISTRO ${new Date().toISOString().slice(0, 10)}` });
  if (error) throw error;
  return { factorId: data.id, qrSvg: data.totp.qr_code, secret: data.totp.secret };
}

export async function verifyTotp(factorId: string, code: string) {
  const { data: ch, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
  if (chErr) throw chErr;
  const { error } = await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code: code.trim() });
  if (error) throw error;
}

export async function removeTotp(factorId: string) {
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) throw error;
}

// ---------- Account deletion ----------

export type DeleteAccountError = 'reauth_required' | 'active_subscription' | 'unavailable' | 'failed';

/**
 * Calls the delete-account Edge Function. Server requires: confirm text, sign-in within 15 min,
 * no active subscription. Throws Error whose message is a DeleteAccountError.
 */
export async function deleteAccount(): Promise<void> {
  const { data, error } = await supabase.functions.invoke('delete-account', { body: { confirm: 'DELETE' } });
  if (error) {
    let code: string | undefined;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        code = ((await ctx.json()) as { error?: string }).error;
      } catch {
        /* not json */
      }
    }
    if (code === 'reauth_required' || code === 'active_subscription') throw new Error(code);
    if (!ctx || ctx.status === 404) throw new Error('unavailable');
    throw new Error('failed');
  }
  if (!(data as { ok?: boolean })?.ok) throw new Error('failed');
  await supabase.auth.signOut({ scope: 'local' });
}
