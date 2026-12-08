import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { zipSync, strToU8, type Zippable } from 'fflate';
import { ensurePdfUnicodeFont } from './pdfUnicodeFont';
import { formatCents } from '../core/money';
import { actLines, actNumber, unitLabel } from '../core/projects/act';
import { buildXlsx, XLSX_MIME } from '../core/export/xlsx';
import { asciiFileName, toCsv, safeFileName } from '../core/export/csv';
import { asBlob } from './saveFile';
import { supabase } from './supabase';
import { PROJECT_FILES_BUCKET } from './projectFiles';
import type { ProjectBundle } from './projectsApi';
import { docT } from '../i18n/docs';
import { intlLocale } from '../i18n/locales';

export type DocCompany = {
  company_name?: string | null;
  company_address?: string | null;
  company_phone?: string | null;
  company_email?: string | null;
  company_tax_number?: string | null;
};

const day = (iso: string, lang = 'uk') =>
  lang === 'uk' ? iso.split('-').reverse().join('.') : new Date(`${iso}T12:00:00Z`).toLocaleDateString(intlLocale(lang), { timeZone: 'UTC' });
const today = () => new Date().toISOString().slice(0, 10);

/** «Акт виконаних робіт» for an object: works, total, signature lines for both parties. */
export async function buildActPdf(
  b: ProjectBundle,
  company: DocCompany,
  opts: { date?: string; lang?: string } = {}
): Promise<{ blob: Blob; fileName: string; totalCents: number }> {
  const lang = opts.lang ?? 'uk';
  const dt = docT(lang);
  const fmt = (c: number) => formatCents(c, cur, intlLocale(lang));
  const date = opts.date || today();
  const cur = b.project.currency || 'EUR';
  const { lines, totalCents } = actLines(b.workItems, lang);
  if (lines.length === 0) throw new Error('NO_WORKS');
  const no = actNumber(b.project.id, date);

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const font = await ensurePdfUnicodeFont(doc);
  const left = 16;
  doc.setFont(font, 'bold');
  doc.setFontSize(15);
  doc.text(dt('actTitle', { no }), 105, 20, { align: 'center' });
  doc.setFont(font, 'normal');
  doc.setFontSize(10);
  doc.text(dt('actDated', { date: day(date, lang) }), 105, 26, { align: 'center' });

  const executor = [company.company_name || '—', company.company_tax_number, company.company_address, company.company_phone, company.company_email]
    .filter(Boolean)
    .join(', ');
  const customer = [b.project.client_name || '—'].join('');
  let y = 36;
  for (const [k, v] of [
    [dt('executor'), executor],
    [dt('customer'), customer],
    [dt('object'), [b.project.name, b.project.address].filter(Boolean).join(', ')],
  ] as const) {
    doc.setFont(font, 'bold');
    doc.text(`${k}:`, left, y);
    doc.setFont(font, 'normal');
    const wrapped = doc.splitTextToSize(v, 150);
    doc.text(wrapped, left + 28, y);
    y += 5 * wrapped.length + 1;
  }

  autoTable(doc, {
    startY: y + 2,
    head: [[dt('colNo'), dt('colWorkFull'), dt('colQty'), dt('colUnit'), dt('colPrice'), dt('colSum')]],
    body: lines.map((l) => [l.n, l.title, l.quantity.toLocaleString(intlLocale(lang)), l.unit, fmt(l.priceCents), fmt(l.totalCents)]),
    foot: [['', dt('total'), '', '', '', fmt(totalCents)]],
    styles: { font, fontSize: 9, cellPadding: 2, textColor: [20, 22, 24] },
    headStyles: { fillColor: [20, 22, 24], textColor: 255, font, fontStyle: 'bold' },
    footStyles: { fillColor: [233, 154, 68], textColor: [20, 22, 24], font, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 9 }, 2: { halign: 'right' }, 3: { halign: 'center' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
    margin: { left, right: 16 },
  });
  let fy = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 8;
  if (fy > 240) {
    doc.addPage();
    fy = 20;
  }
  doc.setFontSize(10);
  doc.text(
    doc.splitTextToSize(
      dt('actStatement', { total: fmt(totalCents) }),
      178
    ),
    left,
    fy
  );
  fy += 22;
  doc.text(`${dt('executor')}: ____________________`, left, fy);
  doc.text(`${dt('customer')}: ____________________`, 115, fy);
  doc.setFontSize(8);
  doc.text(dt('signature'), left + 30, fy + 4);
  doc.text(dt('signature'), 140, fy + 4);
  return { blob: doc.output('blob'), fileName: `${no}.pdf`, totalCents };
}

/** Works and expenses of an object as Excel. */
export function buildObjectXlsx(b: ProjectBundle, lang = 'uk'): Blob {
  const dt = docT(lang);
  const { lines, totalCents } = actLines(b.workItems, lang);
  const expenses = b.expenses.filter((e) => !(e as { deleted_at?: string | null }).deleted_at);
  const bytes = buildXlsx([
    {
      name: dt('sheetWorks'),
      rows: [[dt('colNo'), dt('colWork'), dt('colQty'), dt('colUnit'), `${dt('colPrice')}, €`, `${dt('colSum')}, €`], ...lines.map((l) => [l.n, l.title, l.quantity, l.unit, l.priceCents / 100, l.totalCents / 100]), [], ['', dt('total'), '', '', '', totalCents / 100]],
      widths: [5, 40, 10, 7, 12, 12],
    },
    {
      name: dt('sheetExpenses'),
      rows: [[dt('colDate'), dt('colName'), dt('colCategory'), `${dt('colSum')}, €`], ...expenses.map((e) => [e.expense_date, e.title, e.category, Number(e.amount) || 0])],
      widths: [12, 36, 16, 12],
    },
    {
      name: dt('sheetPayments'),
      rows: [[dt('colDate'), dt('colNote'), `${dt('colSum')}, €`], ...b.prepayments.map((p) => [p.paid_at, p.note || dt('prepayment'), Number(p.amount) || 0])],
      widths: [12, 36, 12],
    },
  ]);
  return asBlob(bytes, XLSX_MIME);
}

/**
 * One ZIP with everything about an object: estimate and act PDFs, Excel, CSV of expenses,
 * photos and documents from private storage (trash excluded).
 */
export async function buildObjectPackage(
  b: ProjectBundle,
  company: DocCompany,
  estimatePdf: Blob | null,
  onProgress?: (s: string) => void,
  lang = 'uk'
): Promise<{ blob: Blob; fileName: string; skipped: string[] }> {
  const dt = docT(lang);
  const files: Zippable = {};
  const skipped: string[] = [];
  if (estimatePdf) files[`${dt('fileEstimate')}.pdf`] = [new Uint8Array(await estimatePdf.arrayBuffer()), { level: 0 }];
  try {
    const act = await buildActPdf(b, company, { lang });
    files[`${dt('fileAct')} ${act.fileName}`] = [new Uint8Array(await act.blob.arrayBuffer()), { level: 0 }];
  } catch {
    skipped.push(dt('skipAct'));
  }
  files[`${dt('fileWorksExpenses')}.xlsx`] = new Uint8Array(await buildObjectXlsx(b, lang).arrayBuffer());
  files[`${dt('sheetExpenses')}.csv`] = strToU8(
    toCsv(
      b.expenses.map((e) => ({ ...e })) as Record<string, unknown>[],
      [
        { key: 'expense_date', header: dt('colDate') },
        { key: 'title', header: dt('colName') },
        { key: 'category', header: dt('colCategory') },
        { key: 'amount', header: `${dt('colSum')}, €`, get: (e) => String(e.amount ?? '').replace('.', ',') },
        { key: 'notes', header: dt('colNote') },
      ]
    )
  );

  onProgress?.(dt('progressFiles'));
  const { data: rows, error } = await supabase
    .from('project_files')
    .select('id, storage_path, original_name, category, deleted_at')
    .eq('project_id', b.project.id)
    .is('deleted_at', null)
    .limit(200);
  if (error) skipped.push(dt('skipFiles'));
  let total = 0;
  const used = new Set<string>();
  for (const f of rows ?? []) {
    const name = safeFileName(String(f.original_name || String(f.storage_path).split('/').pop()), 'file');
    const { data, error: dErr } = await supabase.storage.from(PROJECT_FILES_BUCKET).download(String(f.storage_path));
    if (dErr || !data) {
      skipped.push(name);
      continue;
    }
    total += data.size;
    if (total > 150 * 1024 * 1024) {
      skipped.push(dt('skipTooBig', { name }));
      continue;
    }
    let path = `${dt('folderFiles')}/${safeFileName(String(f.category))}/${name}`;
    for (let i = 2; used.has(path); i += 1) path = `${dt('folderFiles')}/${safeFileName(String(f.category))}/${i}-${name}`;
    used.add(path);
    files[path] = [new Uint8Array(await data.arrayBuffer()), { level: 0 }];
  }
  if (skipped.length) files[`${dt('fileSkipped')}.txt`] = strToU8(skipped.join('\r\n'));
  const zip = zipSync(files, { level: 6 });
  return { blob: asBlob(zip, 'application/zip'), fileName: `maistro-${asciiFileName(b.project.name, 'object')}-documents.zip`, skipped };
}

