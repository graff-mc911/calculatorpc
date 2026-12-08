import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ensurePdfUnicodeFont } from './pdfUnicodeFont';
import { buildXlsx, XLSX_MIME } from '../core/export/xlsx';
import { toCsv } from '../core/export/csv';
import { reportFileStem, reportTables } from '../core/finance/report';
import type { LedgerEntry, Period, Summary } from '../core/finance/ledger';
import { asBlob } from './saveFile';

export type ReportInput = {
  entries: LedgerEntry[];
  period: Period;
  periodLabel: string;
  summary: Summary;
  catLabel: (c: string) => string;
  companyName?: string | null;
};

const money = (n: number) =>
  new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'EUR', currencyDisplay: 'narrowSymbol' }).format(n);
const day = (iso: string) => iso.split('-').reverse().join('.');

export async function financeReportPdf(r: ReportInput): Promise<{ blob: Blob; fileName: string }> {
  const t = reportTables(r.entries, r.period, r.summary, r.catLabel);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const font = await ensurePdfUnicodeFont(doc);
  const left = 16;
  doc.setFont(font, 'bold');
  doc.setFontSize(15);
  doc.text(`Фінансовий звіт: ${r.periodLabel}`, left, 18);
  doc.setFont(font, 'normal');
  doc.setFontSize(9);
  doc.text([r.companyName || 'MAISTRO', `${day(r.period.from)} – ${day(r.period.to)} · створено ${new Date().toLocaleDateString('uk-UA')}`], left, 24);
  const common = {
    styles: { font, fontSize: 9, cellPadding: 2, textColor: [20, 22, 24] as [number, number, number] },
    headStyles: { fillColor: [20, 22, 24] as [number, number, number], textColor: 255, font, fontStyle: 'bold' as const },
    margin: { left, right: 16 },
  };
  autoTable(doc, { ...common, startY: 32, head: [['Показник', 'Сума']], body: t.summary.map(([k, v]) => [k, money(v)]), columnStyles: { 1: { halign: 'right' } } });
  const after = () => ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40) + 6;
  if (t.categories.length) {
    autoTable(doc, { ...common, startY: after(), head: [['Категорія витрат', 'Сума']], body: t.categories.map(([k, v]) => [k, money(v)]), columnStyles: { 1: { halign: 'right' } } });
  }
  autoTable(doc, {
    ...common,
    startY: after(),
    head: [['Дата', 'Тип', 'Опис', 'Категорія', 'Сума', 'ПДВ']],
    body: t.rows.length
      ? t.rows.map((x) => [day(x.date), `${x.kind}\n${x.source}`, x.label, x.category, money(x.amount), x.vat ? money(x.vat) : ''])
      : [['', '', 'Немає записів за цей період', '', '', '']],
    columnStyles: { 0: { cellWidth: 20 }, 4: { halign: 'right' }, 5: { halign: 'right' } },
  });
  doc.setFontSize(8);
  doc.text('Податки — оцінка за даними застосунку. Перевірте з бухгалтером.', left, Math.min(285, after()));
  return { blob: doc.output('blob'), fileName: `${reportFileStem(r.period)}.pdf` };
}

export function financeReportXlsx(r: ReportInput): { blob: Blob; fileName: string } {
  const t = reportTables(r.entries, r.period, r.summary, r.catLabel);
  const bytes = buildXlsx([
    { name: 'Підсумок', rows: [['Показник', 'Сума, €'], ...t.summary, [], ['Період', `${r.period.from} – ${r.period.to}`]], widths: [28, 16] },
    { name: 'Категорії', rows: [['Категорія', 'Сума, €'], ...t.categories], widths: [28, 16] },
    {
      name: 'Записи',
      rows: [['Дата', 'Тип', 'Джерело', 'Опис', 'Категорія', 'Сума, €', 'ПДВ, €'], ...t.rows.map((x) => [x.date, x.kind, x.source, x.label, x.category, x.amount, x.vat])],
      widths: [12, 10, 22, 36, 16, 12, 10],
    },
  ]);
  return { blob: asBlob(bytes, XLSX_MIME), fileName: `${reportFileStem(r.period)}.xlsx` };
}

export function financeReportCsv(r: ReportInput): { blob: Blob; fileName: string } {
  const t = reportTables(r.entries, r.period, r.summary, r.catLabel);
  const csv = toCsv(t.rows, [
    { key: 'date', header: 'Дата' },
    { key: 'kind', header: 'Тип' },
    { key: 'source', header: 'Джерело' },
    { key: 'label', header: 'Опис' },
    { key: 'category', header: 'Категорія' },
    { key: 'amount', header: 'Сума, €', get: (x) => String(x.amount).replace('.', ',') },
    { key: 'vat', header: 'ПДВ, €', get: (x) => String(x.vat).replace('.', ',') },
  ]);
  return { blob: new Blob([csv], { type: 'text/csv;charset=utf-8' }), fileName: `${reportFileStem(r.period)}.csv` };
}
