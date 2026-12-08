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

if (failed) {
  console.error(`\n${failed} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`\nAll auth checks passed (${passed})`);
