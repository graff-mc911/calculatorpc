/** Pure auth helpers (no network) — covered by scripts/verify-auth.mts. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(raw: string): string | null {
  const v = raw.trim();
  if (!v) return 'Введіть email';
  if (v.length > 254 || !EMAIL_RE.test(v)) return 'Невірний формат email';
  return null;
}

/** Min 8 chars, at least one letter and one digit. */
export function validatePassword(pw: string): string | null {
  if (!pw) return 'Введіть пароль';
  if (pw.length < 8) return 'Мінімум 8 символів';
  if (pw.length > 72) return 'Максимум 72 символи';
  if (!/[A-Za-zА-Яа-яІіЇїЄєҐґ]/.test(pw) || !/\d/.test(pw)) return 'Пароль має містити літеру і цифру';
  return null;
}

export function validateTotpCode(code: string): string | null {
  return /^\d{6}$/.test(code.trim()) ? null : 'Код — 6 цифр';
}

/** Supabase error → short Ukrainian message. Never echoes raw server text with internals. */
export function authErrorMessage(err: unknown): string {
  const msg = (err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : '').toLowerCase();
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) return 'Невірний email або пароль';
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) return 'Підтвердьте email — лист уже надіслано';
  if (code === 'user_already_exists' || msg.includes('already registered')) return 'Цей email уже зареєстровано';
  if (code === 'weak_password' || msg.includes('password should')) return 'Пароль занадто простий';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || msg.includes('rate limit'))
    return 'Забагато спроб. Спробуйте пізніше';
  if (code === 'validation_failed' && msg.includes('provider is not enabled')) return 'Цей спосіб входу ще не увімкнено';
  if (msg.includes('provider is not enabled') || msg.includes('unsupported provider')) return 'Цей спосіб входу ще не увімкнено';
  if (code === 'mfa_verification_failed' || msg.includes('invalid totp') || msg.includes('invalid mfa'))
    return 'Невірний код';
  if (code === 'same_password') return 'Новий пароль має відрізнятися від старого';
  if (msg.includes('failed to fetch') || msg.includes('network')) return 'Немає з’єднання з сервером';
  return 'Помилка. Спробуйте ще раз';
}

/** Personal profile stored in auth user_metadata until the profiles table migration (stage 14). */
export type PersonalProfile = {
  first_name: string;
  last_name: string;
  phone: string;
  country: string;
  currency: string;
  language: string;
  profession: string;
};

export const PROFESSIONS = [
  'general',
  'builder',
  'finisher',
  'electrician',
  'plumber',
  'tiler',
  'painter',
  'roofer',
  'installer',
  'handyman',
  'cleaning',
  'landscaping',
  'other',
] as const;

export const PROFESSION_LABELS_UK: Record<(typeof PROFESSIONS)[number], string> = {
  general: 'Генеральний підрядник',
  builder: 'Будівельник',
  finisher: 'Оздоблювальник',
  electrician: 'Електрик',
  plumber: 'Сантехнік',
  tiler: 'Плиточник',
  painter: 'Маляр',
  roofer: 'Покрівельник',
  installer: 'Монтажник',
  handyman: 'Майстер на всі руки',
  cleaning: 'Клінінг',
  landscaping: 'Ландшафтні роботи',
  other: 'Інше',
};

const PHONE_RE = /^\+?[0-9 ()-]{6,20}$/;
const COUNTRY_RE = /^[A-Z]{2}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

/** Trim, cap lengths, reject junk. Returns cleaned profile or field errors. */
export function sanitizePersonalProfile(input: Partial<PersonalProfile>):
  | { ok: true; value: PersonalProfile }
  | { ok: false; errors: Partial<Record<keyof PersonalProfile, string>> } {
  const v: PersonalProfile = {
    first_name: (input.first_name || '').trim().slice(0, 80),
    last_name: (input.last_name || '').trim().slice(0, 80),
    phone: (input.phone || '').trim().slice(0, 20),
    country: (input.country || '').trim().toUpperCase(),
    currency: (input.currency || '').trim().toUpperCase(),
    language: (input.language || '').trim().slice(0, 5),
    profession: (input.profession || '').trim(),
  };
  const errors: Partial<Record<keyof PersonalProfile, string>> = {};
  if (v.phone && !PHONE_RE.test(v.phone)) errors.phone = 'Невірний номер телефону';
  if (v.country && !COUNTRY_RE.test(v.country)) errors.country = 'Код країни — 2 літери (ES, UA, DE)';
  if (v.currency && !CURRENCY_RE.test(v.currency)) errors.currency = 'Код валюти — 3 літери (EUR)';
  if (v.profession && !(PROFESSIONS as readonly string[]).includes(v.profession)) errors.profession = 'Оберіть зі списку';
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: v };
}
