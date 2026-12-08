// Auth UI checks against a mocked Supabase API. Usage: node e2e/auth-flow.mjs <baseUrl>
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const base = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (cond, msg) => {
  if (cond) {
    passed += 1;
    console.log(`OK: ${msg}`);
  } else {
    failed += 1;
    console.error(`FAIL: ${msg}`);
  }
};

async function newPage(opts) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await installSupabaseMock(page, opts);
  return { page, ctx, errors };
}

// 1. Logged out → protected page redirects to /login
{
  const { page, ctx, errors } = await newPage({ loggedIn: false });
  await page.goto(`${base}/finance`, { waitUntil: 'networkidle' });
  check(new URL(page.url()).pathname === '/login', 'protected route redirects to /login when logged out');
  await page.getByRole('button', { name: 'Увійти' }).click();
  check(await page.getByText('Введіть email').isVisible(), 'empty login shows "Введіть email"');
  check(errors.length === 0, `no page errors on /login (${errors.join('; ')})`);
  await ctx.close();
}

// 2. Wrong password → mapped message, no raw server text
{
  const calls = [];
  const { page, ctx } = await newPage({
    loggedIn: false,
    calls,
    auth: { token: { status: 400, json: { code: 'invalid_credentials', message: 'Invalid login credentials' } } },
  });
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill('master@example.com');
  await page.getByLabel('Пароль').fill('wrongpass1');
  await page.getByRole('button', { name: 'Увійти' }).click();
  await page.getByText('Невірний email або пароль').waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.getByText('Невірний email або пароль').isVisible(), 'invalid credentials message shown');
  check(calls.some((c) => c === 'POST /auth/v1/token'), 'password login hits /auth/v1/token');
  await ctx.close();
}

// 3. Successful login → home
{
  const { page, ctx } = await newPage({ loggedIn: false });
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill('master@example.com');
  await page.getByLabel('Пароль').fill('Correct123');
  await page.getByRole('button', { name: 'Увійти' }).click();
  await page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 5000 }).catch(() => {});
  check(new URL(page.url()).pathname === '/', 'successful login navigates to /');
  await ctx.close();
}

// 4. Signup validation + "check email" screen
{
  const calls = [];
  const { page, ctx } = await newPage({
    loggedIn: false,
    calls,
    auth: { signup: { json: { id: 'u2', email: 'new@example.com', aud: 'authenticated', role: '', user_metadata: {}, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' } } },
  });
  await page.goto(`${base}/signup`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill('new@example.com');
  await page.getByLabel('Пароль', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Створити акаунт' }).click();
  check(await page.getByText('Мінімум 8 символів').isVisible(), 'weak password rejected client-side');
  await page.getByLabel('Пароль', { exact: true }).fill('Strong123');
  await page.getByLabel('Повторіть пароль').fill('Strong123');
  await page.getByRole('button', { name: 'Створити акаунт' }).click();
  check(await page.getByText('Потрібна згода', { exact: false }).isVisible(), 'consent required');
  check(!calls.includes('POST /auth/v1/signup'), 'no signup request before validation passes');
  await page.locator('input[type=checkbox]').check();
  await page.getByRole('button', { name: 'Створити акаунт' }).click();
  await page.getByText('Перевірте пошту').waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.getByText('Перевірте пошту').isVisible(), 'signup shows "check email" screen');
  check(calls.includes('POST /auth/v1/signup'), 'signup request sent');
  await ctx.close();
}

// 5. Forgot password — neutral message (no account enumeration)
{
  const calls = [];
  const { page, ctx } = await newPage({ loggedIn: false, calls });
  await page.goto(`${base}/forgot-password`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill('anyone@example.com');
  await page.getByRole('button', { name: 'Надіслати посилання' }).click();
  await page.getByText('Якщо акаунт', { exact: false }).waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.getByText('Якщо акаунт', { exact: false }).isVisible(), 'reset request shows neutral message');
  check(calls.includes('POST /auth/v1/recover'), 'reset request hits /auth/v1/recover');
  await ctx.close();
}

// 6. Personal profile save + validation
{
  const calls = [];
  const { page, ctx, errors } = await newPage({ calls });
  await page.goto(`${base}/profile/personal`, { waitUntil: 'networkidle' });
  await page.getByLabel('Телефон').fill('call me');
  await page.getByRole('button', { name: 'Зберегти' }).click();
  check(await page.getByText('Невірний номер телефону').isVisible(), 'invalid phone rejected');
  check(!calls.includes('PUT /auth/v1/user'), 'no save request with invalid data');
  await page.getByLabel('Телефон').fill('+34 600 123 456');
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await page.getByText('Збережено').waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.getByText('Збережено').isVisible(), 'profile saved');
  check(calls.includes('PUT /auth/v1/user'), 'profile save hits PUT /auth/v1/user');
  check(errors.length === 0, `no page errors on personal profile (${errors.join('; ')})`);
  await ctx.close();
}

// 7. Security page: delete guarded by confirm text; sign out others calls logout
{
  const calls = [];
  const { page, ctx, errors } = await newPage({ calls });
  await page.goto(`${base}/profile/security`, { waitUntil: 'networkidle' });
  check(await page.getByRole('button', { name: 'Увімкнути 2FA' }).isVisible(), '2FA enable button visible');
  const del = page.getByRole('button', { name: 'Видалити назавжди' });
  check(await del.isDisabled(), 'delete disabled until confirm text typed');
  await page.getByLabel('Підтвердження видалення').fill('ВИДАЛИТИ');
  check(await del.isEnabled(), 'delete enabled after confirm text');
  await page.getByRole('button', { name: 'Вийти на інших пристроях' }).click();
  await page.getByText('Вихід на інших пристроях виконано').waitFor({ timeout: 5000 }).catch(() => {});
  check(calls.includes('POST /auth/v1/logout'), 'sign out others hits /auth/v1/logout');
  check(errors.length === 0, `no page errors on security (${errors.join('; ')})`);
  await page.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/security.png` : '/tmp/security.png' });
  await ctx.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
