// Stage 17: 8 languages — device language detected, manual switch, regional formats,
// documents (report CSV/Excel, object package) generated in the chosen language.
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const BASE = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let passed = 0;
let failed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));
const U = '11111111-1111-4111-8111-111111111111';
const now = new Date();
const y = now.getFullYear();
const mo = String(now.getMonth() + 1).padStart(2, '0');
const tables = {
  projects: [{ id: 'p1', user_id: U, name: 'Wohnung Berlin', address: 'Berlin', client_name: 'Anna Schmidt', status: 'in_progress', currency: 'EUR', expense_budget: 0, deleted_at: null, created_at: `${y}-01-02`, updated_at: `${y}-01-02` }],
  project_work_items: [{ id: 'w1', project_id: 'p1', user_id: U, title: 'Fliesen verlegen', category: 'tiling', group_key: '', quantity: 10, unit: 'm2', unit_price: 123.456, sort_order: 0 }],
  project_expenses: [{ id: 'e1', project_id: 'p1', user_id: U, title: 'Kleber', category: 'materials', amount: 1234.5, expense_date: `${y}-${mo}-02` }],
  project_prepayments: [],
  project_files: [],
  invoices: [],
  expense_documents: [],
  receipts: [],
  invoice_payments: [],
  subscriptions: [{ user_id: U, status: 'trialing', trial_end: new Date(Date.now() + 9 * 864e5).toISOString() }],
};

// 1) first visit on a Polish phone → Polish, no manual choice needed
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pl-PL' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await installSupabaseMock(page, { stateful: true, tables, language: null });
  await page.goto(`${BASE}/profile`, { waitUntil: 'networkidle' });
  check(await page.getByRole('heading', { name: 'Profil' }).isVisible(), 'device language pl-PL detected');
  check((await page.evaluate(() => document.documentElement.lang)) === 'pl', '<html lang> follows the language');
  check(await page.getByText('Dane osobowe').isVisible() && await page.getByText('Wyloguj').isVisible(), 'profile in Polish');
  check(await page.getByRole('link', { name: /Finanse/ }).first().isVisible().catch(() => false) || (await page.getByText('Finanse').count()) > 0, 'main menu in Polish');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}

// 2) manual switch to German, persists; money/date formats; paywall; documents in German
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'uk-UA', acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await installSupabaseMock(page, { stateful: true, tables, language: null });
  await page.goto(`${BASE}/language`, { waitUntil: 'networkidle' });
  check(await page.getByRole('radio', { name: 'Автоматично — мова пристрою' }).getAttribute('aria-checked') === 'true', 'Ukrainian device → Ukrainian, «automatic» selected');
  check((await page.getByRole('radio').count()) === 9, 'picker: automatic + 8 languages');
  await page.getByRole('radio', { name: 'Deutsch' }).click();
  check(await page.getByRole('heading', { name: 'Sprache' }).waitFor({ timeout: 5000 }).then(() => true, () => false), 'switches instantly to German');
  await page.reload({ waitUntil: 'networkidle' });
  check(await page.getByRole('radio', { name: 'Deutsch' }).getAttribute('aria-checked') === 'true', 'choice survives reload');

  await page.goto(`${BASE}/finance`, { waitUntil: 'networkidle' });
  check(await page.getByRole('heading', { name: 'Finanzen' }).isVisible(), 'finance in German');
  const expenses = (await page.getByTestId('expenses').textContent()).replace(/\s/g, ' ');
  check(expenses === '1.234,50 €', `German money format (${expenses})`);
  const monthLabel = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(now);
  check(await page.getByText(monthLabel, { exact: true }).isVisible(), `German month name (${monthLabel})`);
  const report = page.getByLabel('Bericht für Zeitraum');
  const grab = async (click) => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), click()]);
    return readFileSync(await d.path());
  };
  const csv = (await grab(() => report.getByRole('button', { name: 'CSV', exact: true }).click())).toString('utf8');
  check(csv.startsWith('﻿Datum;Art;Quelle;Beschreibung;Kategorie') && csv.includes('Objektausgabe') && csv.includes('Material'), 'finance CSV in German');
  const xz = unzipSync(new Uint8Array(await grab(() => report.getByRole('button', { name: 'Excel', exact: true }).click())));
  check(strFromU8(xz['xl/workbook.xml']).includes('Übersicht') && strFromU8(xz['xl/workbook.xml']).includes('Buchungen'), 'finance Excel sheets in German');

  await page.goto(`${BASE}/paywall`, { waitUntil: 'networkidle' });
  check(await page.getByRole('button', { name: 'PRO für 10 €/Monat' }).isVisible(), 'paywall in German');
  check(await page.getByText(/^Testphase bis \d{1,2}\.\d{1,2}\.\d{4}\./).isVisible(), 'trial note with German date');

  await page.goto(`${BASE}/projects/p1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: /^PDF \S/ }).click();
  const zipBtn = page.getByRole('button', { name: /ZIP/ });
  const zbytes = await grab(() => zipBtn.click());
  const names = Object.keys(unzipSync(new Uint8Array(zbytes)));
  check(names.includes('Leistungen und Ausgaben.xlsx') && names.includes('Ausgaben.csv') && names.some((n) => n.startsWith('Protokoll A-')), `object package in German (${names.join(', ')})`);
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);

  await page.goto(`${BASE}/language`, { waitUntil: 'networkidle' });
  await page.getByRole('radio', { name: 'Automatisch — Gerätesprache' }).click();
  check(await page.getByRole('heading', { name: 'Мова' }).waitFor({ timeout: 5000 }).then(() => true, () => false), '«automatic» returns to the device language');
  await ctx.close();
}

// 3) existing user with an older non-UI language keeps it (nothing silently changed)
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const page = await ctx.newPage();
  await installSupabaseMock(page, { stateful: true, tables, language: 'ru' });
  await page.goto(`${BASE}/language`, { waitUntil: 'networkidle' });
  check((await page.getByRole('radio', { checked: true }).innerText()).includes('Русский'), 'legacy language kept and shown');
  await ctx.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
