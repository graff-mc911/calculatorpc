// Documents: finance report PDF/Excel/CSV, act of works PDF, object package ZIP (mocked Supabase).
// Usage: node e2e/documents-flow.mjs <baseUrl>
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const base = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));

const now = new Date();
const y = now.getFullYear();
const mo = String(now.getMonth() + 1).padStart(2, '0');
const U = '11111111-1111-4111-8111-111111111111';
const tables = {
  projects: [{ id: 'p1', user_id: U, name: 'Квартира, вул. Шевченка, 12', address: 'Мадрид', client_name: 'Олександр Коваль', status: 'in_progress', currency: 'EUR', expense_budget: 0, deleted_at: null, created_at: `${y}-01-02`, updated_at: `${y}-01-02` }],
  project_work_items: [
    { id: 'w1', project_id: 'p1', user_id: U, title: 'Укладання плитки', category: 'tiling', group_key: '', quantity: 12.5, unit: 'm2', unit_price: 28.4, sort_order: 0 },
    { id: 'w2', project_id: 'p1', user_id: U, title: 'Грунтування', category: 'other', group_key: '', quantity: 12.5, unit: 'm2', unit_price: 0.1, sort_order: 1 },
  ],
  project_expenses: [{ id: 'e1', project_id: 'p1', user_id: U, title: 'Клей', category: 'materials', amount: 48.9, expense_date: `${y}-${mo}-02` }],
  project_prepayments: [{ id: 'pp', project_id: 'p1', user_id: U, amount: 200, paid_at: `${y}-${mo}-01` }],
  project_files: [{ id: 'f1', owner_id: U, project_id: 'p1', category: 'photo', storage_path: `${U}/p1/kitchen.jpg`, original_name: 'kitchen.jpg', deleted_at: null }],
  invoices: [{ id: 'i1', user_id: U, status: 'paid', date: `${y}-${mo}-03`, total_gross: 121, total_net: 100, document_number: 'R-1', created_at: `${y}-${mo}-03` }],
  expense_documents: [],
  receipts: [],
  invoice_payments: [],
};

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await installSupabaseMock(page, { stateful: true, tables });
const grab = async (click) => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), click()]);
  return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) };
};

await page.goto(`${base}/finance`, { waitUntil: 'networkidle' });
const report = page.getByLabel('Звіт за період');
const pdf = await grab(() => report.getByRole('button', { name: 'PDF', exact: true }).click());
check(/^maistro-finance-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.pdf$/.test(pdf.name) && pdf.bytes.subarray(0, 5).toString() === '%PDF-', 'finance report PDF for the period');
const xlsx = await grab(() => report.getByRole('button', { name: 'Excel', exact: true }).click());
const xz = unzipSync(new Uint8Array(xlsx.bytes));
check(xlsx.name.endsWith('.xlsx') && !!xz['xl/workbook.xml'], 'finance report Excel is a valid workbook package');
const wbXml = strFromU8(xz['xl/workbook.xml']);
check(wbXml.includes('Підсумок') && wbXml.includes('Записи'), 'Excel has summary and entries sheets');
check(strFromU8(xz['xl/worksheets/sheet3.xml']).includes('<v>200</v>') && strFromU8(xz['xl/worksheets/sheet3.xml']).includes('<v>-48.9</v>'), 'entries sheet has advance and object expense as numbers');
const csv = await grab(() => report.getByRole('button', { name: 'CSV', exact: true }).click());
const csvText = csv.bytes.toString('utf8');
check(csvText.startsWith('﻿Дата;Тип;Джерело') && csvText.includes(';-48,9'), 'CSV with BOM, «;» and decimal comma');

await page.goto(`${base}/projects/p1`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'More' }).click();
await page.getByRole('button', { name: 'PDF кошторис' }).click();
const act = await grab(() => page.getByRole('button', { name: 'Акт виконаних робіт' }).click());
check(/^A-\d{8}-p1\.pdf$/.test(act.name) && act.bytes.subarray(0, 5).toString() === '%PDF-', 'act of works PDF downloaded');

await page.getByRole('button', { name: 'More' }).click();
await page.getByRole('button', { name: 'PDF кошторис' }).click();
const zip = await grab(() => page.getByRole('button', { name: 'Усі документи (ZIP)' }).click());
const z = unzipSync(new Uint8Array(zip.bytes));
const names = Object.keys(z);
check(zip.name === 'maistro-kvartyra-vul.-shevchenka-12-documents.zip', 'package named after the object (ASCII for all browsers)');
check(names.includes('Кошторис.pdf') && names.some((n) => n.startsWith('Акт A-')), 'package has estimate and act PDFs');
check(names.includes('Роботи та витрати.xlsx') && names.includes('Витрати.csv'), 'package has Excel and CSV');
check(names.includes('Файли/photo/kitchen.jpg') && strFromU8(z['Файли/photo/kitchen.jpg']) === 'FAKEJPEG', 'package includes object photos from private storage');
check(!names.includes('Не включено.txt'), 'nothing skipped');
check(errors.length === 0, `no page errors (${errors.join('; ')})`);

await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
