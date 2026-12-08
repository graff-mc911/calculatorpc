import { cleanupUserTables, type CleanupDb } from '../supabase/functions/_shared/account/cleanup.ts';
import {
  authErrorMessage,
  sanitizePersonalProfile,
  validateEmail,
  validatePassword,
  validateTotpCode,
} from '../src/features/auth/validation.ts';

let failed = 0;
let passed = 0;
const ok = (cond: boolean, msg: string) => {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL: ${msg}`);
  }
};

ok(validateEmail('') !== null, 'empty email rejected');
ok(validateEmail('a@b') !== null, 'email without tld rejected');
ok(validateEmail(' master@example.com ') === null, 'valid email with spaces accepted');
ok(validateEmail('a b@example.com') !== null, 'email with space rejected');

ok(validatePassword('') !== null, 'empty password rejected');
ok(validatePassword('abc12') !== null, 'short password rejected');
ok(validatePassword('abcdefgh') !== null, 'letters only rejected');
ok(validatePassword('12345678') !== null, 'digits only rejected');
ok(validatePassword('пароль123') === null, 'cyrillic letters + digits accepted');
ok(validatePassword('Abcdefg1') === null, 'latin + digit accepted');
ok(validatePassword('a1'.repeat(40)) !== null, '>72 chars rejected (bcrypt limit)');

ok(validateTotpCode('123456') === null, '6 digits ok');
ok(validateTotpCode('12345') !== null, '5 digits rejected');
ok(validateTotpCode('12a456') !== null, 'letters rejected');

ok(authErrorMessage({ code: 'invalid_credentials', message: 'x' }) === 'Невірний email або пароль', 'invalid creds mapped');
ok(authErrorMessage({ message: 'Email not confirmed' }).startsWith('Підтвердьте'), 'unconfirmed mapped');
ok(authErrorMessage({ message: 'Unsupported provider: provider is not enabled' }) === 'Цей спосіб входу ще не увімкнено', 'disabled provider mapped');
ok(authErrorMessage({ message: 'some internal db detail' }) === 'Помилка. Спробуйте ще раз', 'unknown error not leaked');
ok(authErrorMessage(null) === 'Помилка. Спробуйте ще раз', 'null error safe');

const good = sanitizePersonalProfile({ first_name: '  Іван ', last_name: 'Коваль', phone: '+34 600 123 456', country: 'es', currency: 'eur', language: 'uk', profession: 'tiler' });
ok(good.ok && good.value.first_name === 'Іван' && good.value.country === 'ES' && good.value.currency === 'EUR', 'profile trimmed & uppercased');
const bad = sanitizePersonalProfile({ phone: 'call me', country: 'Spain', currency: 'euro', profession: 'hacker' });
ok(!bad.ok && !!bad.errors.phone && !!bad.errors.country && !!bad.errors.currency && !!bad.errors.profession, 'bad profile fields rejected');
const long = sanitizePersonalProfile({ first_name: 'x'.repeat(500) });
ok(long.ok && long.value.first_name.length === 80, 'name capped at 80');

// ---- delete-account table cleanup follows the real schema (items have no user_id) ----
await (async () => {
  const U = 'u1';
  const schema: Record<string, string[]> = {
    expense_documents: ['id', 'user_id'],
    expense_document_items: ['id', 'expense_document_id'],
    company_profile: ['id', 'user_id'],
  };
  const rows: Record<string, Array<Record<string, string>>> = {
    expense_documents: [{ id: 'd1', user_id: U }, { id: 'd2', user_id: U }, { id: 'd9', user_id: 'other' }],
    expense_document_items: [{ id: 'i1', expense_document_id: 'd1' }, { id: 'i2', expense_document_id: 'd2' }, { id: 'i9', expense_document_id: 'd9' }],
    company_profile: [{ id: 'c1', user_id: U }, { id: 'c9', user_id: 'other' }],
  };
  const col = (t: string, c: string) => (schema[t]?.includes(c) ? null : { code: schema[t] ? '42703' : '42P01' });
  const db: CleanupDb = {
    selectIds: async (t, c, v) => ({ ids: (rows[t] ?? []).filter((r) => r[c] === v).map((r) => r.id), error: col(t, c) }),
    deleteIn: async (t, c, vs) => {
      const e = col(t, c);
      if (!e) rows[t] = rows[t].filter((r) => !vs.includes(r[c]));
      return { error: e };
    },
  };
  const res = await cleanupUserTables(db, U);
  ok(res.ok, `cleanup succeeds on the migration schema (${JSON.stringify(res)})`);
  ok(rows.expense_document_items.map((r) => r.id).join() === 'i9', 'own items deleted via their documents, others kept');
  ok(rows.expense_documents.map((r) => r.id).join() === 'd9' && rows.company_profile.map((r) => r.id).join() === 'c9', 'own documents and profile deleted, others kept');

  delete schema.expense_documents; delete schema.expense_document_items;
  ok((await cleanupUserTables(db, U)).ok, 'tables missing in this environment are skipped');

  const failing: CleanupDb = { selectIds: async () => ({ ids: ['d1'], error: null }), deleteIn: async (t) => ({ error: t === 'expense_document_items' ? { code: '42501' } : null }) };
  const f = await cleanupUserTables(failing, U);
  ok(!f.ok && f.table === 'expense_document_items', 'a real error stops cleanup and names the table');
})();

if (failed) {
  console.error(`\n${failed} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`\nAll auth checks passed (${passed})`);
