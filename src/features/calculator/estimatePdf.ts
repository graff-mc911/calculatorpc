import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ensurePdfUnicodeFont } from '../../lib/pdfUnicodeFont';
import { formatCents } from '../../core/money';
import type { CalcResult } from '../../core/calc/types';
import { WORKS } from '../../core/calc/works';

export type EstimateCompany = {
  company_name?: string | null;
  company_address?: string | null;
  company_phone?: string | null;
  company_email?: string | null;
  company_tax_number?: string | null;
};

const qty = (n: number) => String(n).replace('.', ',');

/** Client-facing estimate PDF for one calculation (Cyrillic-safe font). */
export async function buildEstimatePdf(r: CalcResult, opts: { company?: EstimateCompany | null; title?: string; currency?: string }): Promise<Blob> {
  const cur = opts.currency || 'EUR';
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const font = await ensurePdfUnicodeFont(doc);
  const left = 16;
  let y = 18;

  const c = opts.company || {};
  doc.setFont(font, 'bold');
  doc.setFontSize(13);
  doc.text(c.company_name || 'MAISTRO', left, y);
  doc.setFont(font, 'normal');
  doc.setFontSize(9);
  const contact = [c.company_address, c.company_phone, c.company_email, c.company_tax_number].filter(Boolean).join(' · ');
  if (contact) doc.text(doc.splitTextToSize(contact, 178), left, (y += 5));

  y += 10;
  doc.setFont(font, 'bold');
  doc.setFontSize(16);
  doc.text(opts.title || `Кошторис: ${WORKS[r.workType].label}`, left, y);
  doc.setFont(font, 'normal');
  doc.setFontSize(9);
  doc.text(new Date().toLocaleDateString('uk-UA'), 194, y, { align: 'right' });

  y += 7;
  const geo = [
    r.area !== undefined ? `Площа: ${qty(r.area)} м²` : '',
    r.volume !== undefined ? `Об’єм: ${qty(r.volume)} м³` : '',
    r.perimeter !== undefined ? `Периметр: ${qty(r.perimeter)} м` : '',
    `Запас: ${r.wastePercent}%`,
    `Тривалість: ~${qty(r.durationDays)} дн.`,
  ].filter(Boolean).join('   ');
  doc.text(geo, left, y);

  autoTable(doc, {
    startY: y + 4,
    head: [['Найменування', 'Кількість', 'Од.', 'Ціна', 'Сума']],
    body: [
      ...r.materials.map((m) => [
        m.packs !== undefined ? `${m.name} (${m.packLabel})` : m.name,
        m.packs !== undefined ? `${m.packs}` : qty(m.quantity),
        m.packs !== undefined ? 'уп.' : m.unit,
        formatCents(m.unitPriceCents, cur),
        formatCents(m.totalCents, cur),
      ]),
      ...(r.materialsMarkupCents ? [['Доставка та організація матеріалів', '', '', '', formatCents(r.materialsMarkupCents, cur)]] : []),
      [`Роботи: ${WORKS[r.workType].label}`, qty(r.laborQuantity), r.laborUnit, r.laborQuantity ? formatCents(Math.round(r.laborCents / r.laborQuantity), cur) : '', formatCents(r.laborCents, cur)],
    ],
    foot: [['Разом', '', '', '', formatCents(r.totalCents, cur)]],
    styles: { font, fontSize: 9, cellPadding: 2.2, textColor: [20, 22, 24] },
    headStyles: { fillColor: [20, 22, 24], textColor: 255, font, fontStyle: 'bold' },
    footStyles: { fillColor: [233, 154, 68], textColor: [20, 22, 24], font, fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'center' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    margin: { left, right: 16 },
  });

  let fy = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 8;
  doc.setFontSize(8);
  const notes = [
    'Кошторис орієнтовний і розрахований за введеними розмірами та типовими нормами витрати матеріалів.',
    ...(r.needsProfessionalCheck ? ['Роботи потребують перевірки кваліфікованим фахівцем.'] : []),
  ];
  for (const n of notes) {
    doc.text(doc.splitTextToSize(n, 178), left, fy);
    fy += 5;
  }
  return doc.output('blob');
}
