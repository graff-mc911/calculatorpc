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

export type DocCompany = {
  company_name?: string | null;
  company_address?: string | null;
  company_phone?: string | null;
  company_email?: string | null;
  company_tax_number?: string | null;
};

const day = (iso: string) => iso.split('-').reverse().join('.');
const today = () => new Date().toISOString().slice(0, 10);

/** «Акт виконаних робіт» for an object: works, total, signature lines for both parties. */
export async function buildActPdf(
  b: ProjectBundle,
  company: DocCompany,
  opts: { date?: string } = {}
): Promise<{ blob: Blob; fileName: string; totalCents: number }> {
  const date = opts.date || today();
  const cur = b.project.currency || 'EUR';
  const { lines, totalCents } = actLines(b.workItems);
  if (lines.length === 0) throw new Error('NO_WORKS');
  const no = actNumber(b.project.id, date);

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const font = await ensurePdfUnicodeFont(doc);
  const left = 16;
  doc.setFont(font, 'bold');
  doc.setFontSize(15);
  doc.text(`Акт виконаних робіт № ${no}`, 105, 20, { align: 'center' });
  doc.setFont(font, 'normal');
  doc.setFontSize(10);
  doc.text(`від ${day(date)}`, 105, 26, { align: 'center' });

  const executor = [company.company_name || '—', company.company_tax_number, company.company_address, company.company_phone, company.company_email]
    .filter(Boolean)
    .join(', ');
  const customer = [b.project.client_name || '—'].join('');
  let y = 36;
  for (const [k, v] of [
    ['Виконавець', executor],
    ['Замовник', customer],
    ['Об’єкт', [b.project.name, b.project.address].filter(Boolean).join(', ')],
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
    head: [['№', 'Найменування робіт', 'Кількість', 'Од.', 'Ціна', 'Сума']],
    body: lines.map((l) => [l.n, l.title, String(l.quantity).replace('.', ','), l.unit, formatCents(l.priceCents, cur), formatCents(l.totalCents, cur)]),
    foot: [['', 'Разом', '', '', '', formatCents(totalCents, cur)]],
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
      `Роботи на загальну суму ${formatCents(totalCents, cur)} виконано в повному обсязі та в строк. Замовник претензій щодо обсягу, якості та строків виконання робіт не має.`,
      178
    ),
    left,
    fy
  );
  fy += 22;
  doc.text('Виконавець: ____________________', left, fy);
  doc.text('Замовник: ____________________', 115, fy);
  doc.setFontSize(8);
  doc.text('(підпис)', left + 30, fy + 4);
  doc.text('(підпис)', 140, fy + 4);
  return { blob: doc.output('blob'), fileName: `${no}.pdf`, totalCents };
}

/** Works and expenses of an object as Excel. */
export function buildObjectXlsx(b: ProjectBundle): Blob {
  const { lines, totalCents } = actLines(b.workItems);
  const expenses = b.expenses.filter((e) => !(e as { deleted_at?: string | null }).deleted_at);
  const bytes = buildXlsx([
    {
      name: 'Роботи',
      rows: [['№', 'Робота', 'Кількість', 'Од.', 'Ціна, €', 'Сума, €'], ...lines.map((l) => [l.n, l.title, l.quantity, l.unit, l.priceCents / 100, l.totalCents / 100]), [], ['', 'Разом', '', '', '', totalCents / 100]],
      widths: [5, 40, 10, 7, 12, 12],
    },
    {
      name: 'Витрати',
      rows: [['Дата', 'Назва', 'Категорія', 'Сума, €'], ...expenses.map((e) => [e.expense_date, e.title, e.category, Number(e.amount) || 0])],
      widths: [12, 36, 16, 12],
    },
    {
      name: 'Оплати',
      rows: [['Дата', 'Примітка', 'Сума, €'], ...b.prepayments.map((p) => [p.paid_at, p.note || 'Аванс', Number(p.amount) || 0])],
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
  onProgress?: (s: string) => void
): Promise<{ blob: Blob; fileName: string; skipped: string[] }> {
  const files: Zippable = {};
  const skipped: string[] = [];
  if (estimatePdf) files[`Кошторис.pdf`] = [new Uint8Array(await estimatePdf.arrayBuffer()), { level: 0 }];
  try {
    const act = await buildActPdf(b, company);
    files[`Акт ${act.fileName}`] = [new Uint8Array(await act.blob.arrayBuffer()), { level: 0 }];
  } catch {
    skipped.push('акт (немає робіт з ціною)');
  }
  files['Роботи та витрати.xlsx'] = new Uint8Array(await buildObjectXlsx(b).arrayBuffer());
  files['Витрати.csv'] = strToU8(
    toCsv(
      b.expenses.map((e) => ({ ...e })) as Record<string, unknown>[],
      [
        { key: 'expense_date', header: 'Дата' },
        { key: 'title', header: 'Назва' },
        { key: 'category', header: 'Категорія' },
        { key: 'amount', header: 'Сума, €', get: (e) => String(e.amount ?? '').replace('.', ',') },
        { key: 'notes', header: 'Примітка' },
      ]
    )
  );

  onProgress?.('Фото й документи…');
  const { data: rows, error } = await supabase
    .from('project_files')
    .select('id, storage_path, original_name, category, deleted_at')
    .eq('project_id', b.project.id)
    .is('deleted_at', null)
    .limit(200);
  if (error) skipped.push('файли об’єкта (сховище ще не підключене)');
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
      skipped.push(`${name} (понад 150 МБ)`);
      continue;
    }
    let path = `Файли/${safeFileName(String(f.category))}/${name}`;
    for (let i = 2; used.has(path); i += 1) path = `Файли/${safeFileName(String(f.category))}/${i}-${name}`;
    used.add(path);
    files[path] = [new Uint8Array(await data.arrayBuffer()), { level: 0 }];
  }
  if (skipped.length) files['Не включено.txt'] = strToU8(skipped.join('\r\n'));
  const zip = zipSync(files, { level: 6 });
  return { blob: asBlob(zip, 'application/zip'), fileName: `maistro-${asciiFileName(b.project.name, 'object')}-documents.zip`, skipped };
}

