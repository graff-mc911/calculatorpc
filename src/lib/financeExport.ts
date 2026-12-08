import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ensurePdfUnicodeFont } from './pdfUnicodeFont';
import { buildXlsx, XLSX_MIME } from '../core/export/xlsx';
import { toCsv } from '../core/export/csv';
import { reportFileStem, reportTables } from '../core/finance/report';
import type { LedgerEntry, Period, Summary } from '../core/finance/ledger';
import { asBlob } from './saveFile';
import { docT } from '../i18n/docs';
import { intlLocale } from '../i18n/locales';

export type ReportInput = {
  entries: LedgerEntry[];
  period: Period;
  periodLabel: string;
  summary: Summary;
  catLabel: (c: string) => string;
  companyName?: string | null;
  /** Document language (default Ukrainian, the original behaviour). */
  lang?: string;
};

const moneyFmt = (lang: string) => (n: number) =>
  new Intl.NumberFormat(intlLocale(lang), { style: 'currency', currency: 'EUR', currencyDisplay: 'narrowSymbol' }).format(n);
const day = (iso: string) => iso.split('-').reverse().join('.');

export async function financeReportPdf(r: ReportInput): Promise<{ blob: Blob; fileName: string }> {
  const lang = r.lang ?? 'uk';
  const dt = docT(lang);
  const money = moneyFmt(lang);
  const t = reportTables(r.entries, r.period, r.summary, r.catLabel, lang);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const font = await ensurePdfUnicodeFont(doc);
  const left = 16;
  doc.setFont(font, 'bold');
  doc.setFontSize(15);
  doc.text(dt('reportTitle', { period: r.periodLabel }), left, 18);
  doc.setFont(font, 'normal');
  doc.setFontSize(9);
  doc.text([r.companyName || 'MAISTRO', `${day(r.period.from)} – ${day(r.period.to)} · ${dt('created', { date: new Date().toLocaleDateString(intlLocale(lang)) })}`], left, 24);
  const common = {
    styles: { font, fontSize: 9, cellPadding: 2, textColor: [20, 22, 24] as [number, number, number] },
    headStyles: { fillColor: [20, 22, 24] as [number, number, number], textColor: 255, font, fontStyle: 'bold' as const },
    margin: { left, right: 16 },
  };
  autoTable(doc, { ...common, startY: 32, head: [[dt('indicator'), dt('colSum')]], body: t.summary.map(([k, v]) => [k, money(v)]), columnStyles: { 1: { halign: 'right' } } });
  const after = () => ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40) + 6;
  if (t.categories.length) {
    autoTable(doc, { ...common, startY: after(), head: [[dt('expenseCategory'), dt('colSum')]], body: t.categories.map(([k, v]) => [k, money(v)]), columnStyles: { 1: { halign: 'right' } } });
  }
  autoTable(doc, {
    ...common,
    startY: after(),
    head: [[dt('colDate'), dt('colType'), dt('colDescription'), dt('colCategory'), dt('colSum'), dt('colVat')]],
    body: t.rows.length
      ? t.rows.map((x) => [day(x.date), `${x.kind}\n${x.source}`, x.label, x.category, money(x.amount), x.vat ? money(x.vat) : ''])
      : [['', '', dt('noRows'), '', '', '']],
    columnStyles: { 0: { cellWidth: 20 }, 4: { halign: 'right' }, 5: { halign: 'right' } },
  });
  doc.setFontSize(8);
  doc.text(dt('taxNote'), left, Math.min(285, after()));
  return { blob: doc.output('blob'), fileName: `${reportFileStem(r.period)}.pdf` };
}

export function financeReportXlsx(r: ReportInput): { blob: Blob; fileName: string } {
  const lang = r.lang ?? 'uk';
  const dt = docT(lang);
  const t = reportTables(r.entries, r.period, r.summary, r.catLabel, lang);
  const bytes = buildXlsx([
    { name: dt('sheetSummary'), rows: [[dt('indicator'), `${dt('colSum')}, €`], ...t.summary, [], [dt('period'), `${r.period.from} – ${r.period.to}`]], widths: [28, 16] },
    { name: dt('sheetCategories'), rows: [[dt('colCategory'), `${dt('colSum')}, €`], ...t.categories], widths: [28, 16] },
    {
      name: dt('sheetEntries'),
      rows: [[dt('colDate'), dt('colType'), dt('colSource'), dt('colDescription'), dt('colCategory'), `${dt('colSum')}, €`, `${dt('colVat')}, €`], ...t.rows.map((x) => [x.date, x.kind, x.source, x.label, x.category, x.amount, x.vat])],
      widths: [12, 10, 22, 36, 16, 12, 10],
    },
  ]);
  return { blob: asBlob(bytes, XLSX_MIME), fileName: `${reportFileStem(r.period)}.xlsx` };
}

export function financeReportCsv(r: ReportInput): { blob: Blob; fileName: string } {
  const lang = r.lang ?? 'uk';
  const dt = docT(lang);
  const t = reportTables(r.entries, r.period, r.summary, r.catLabel, lang);
  const csv = toCsv(t.rows, [
    { key: 'date', header: dt('colDate') },
    { key: 'kind', header: dt('colType') },
    { key: 'source', header: dt('colSource') },
    { key: 'label', header: dt('colDescription') },
    { key: 'category', header: dt('colCategory') },
    { key: 'amount', header: `${dt('colSum')}, €`, get: (x) => String(x.amount).replace('.', ',') },
    { key: 'vat', header: `${dt('colVat')}, €`, get: (x) => String(x.vat).replace('.', ',') },
  ]);
  return { blob: new Blob([csv], { type: 'text/csv;charset=utf-8' }), fileName: `${reportFileStem(r.period)}.csv` };
}
