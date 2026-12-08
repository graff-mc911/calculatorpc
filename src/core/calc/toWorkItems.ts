import type { CalcResult } from './types';

/** One row for project_work_items, without project/group (added by the caller). */
export interface WorkItemDraft {
  title: string;
  category: string;
  quantity: number;
  unit: string;
  /** Euros (project_work_items.unit_price is numeric(…,2)). */
  unit_price: number;
}

/**
 * Lines saved to an object for a calculation. The material markup is saved as its own line,
 * so the object's total equals the calculator total (materials + markup + labour).
 */
export function workItemsFromResult(
  result: CalcResult,
  opts: { workLabel: string; laborUnit: string; markupPercent: number },
): WorkItemDraft[] {
  const laborPrice = result.laborQuantity ? result.laborCents / 100 / result.laborQuantity : 0;
  const rows: WorkItemDraft[] = [
    {
      title: opts.workLabel,
      category: result.workType,
      quantity: result.laborQuantity,
      unit: opts.laborUnit,
      unit_price: Math.round(laborPrice * 100) / 100,
    },
  ];
  for (const m of result.materials) {
    rows.push({
      title: m.packs !== undefined ? `${m.name} (${m.packLabel})` : m.name,
      category: 'materials',
      quantity: m.packs ?? m.quantity,
      unit: m.packs !== undefined ? 'уп.' : m.unit,
      unit_price: m.unitPriceCents / 100,
    });
  }
  if (result.materialsMarkupCents > 0) {
    rows.push({
      title: `Націнка на матеріали (${opts.markupPercent}%)`,
      category: 'materials',
      quantity: 1,
      unit: 'шт',
      unit_price: result.materialsMarkupCents / 100,
    });
  }
  return rows;
}
