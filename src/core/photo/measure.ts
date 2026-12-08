/**
 * Photo measurements with explicit calibration.
 * A length on a photo is only converted to metres after the user marks a reference
 * line of known real length. Perspective is NOT corrected: results are approximate
 * and valid only for lines in the same plane and at a similar distance as the reference.
 */
export type Pt = { x: number; y: number };
export type Shape =
  | { kind: 'line'; a: Pt; b: Pt; reference?: boolean }
  | { kind: 'arrow'; a: Pt; b: Pt }
  | { kind: 'text'; at: Pt; text: string };

export const distPx = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** metres per pixel from the reference line, or null if no usable reference. */
export function scaleFromReference(shapes: Shape[], referenceMetres: number | null): number | null {
  if (!referenceMetres || !(referenceMetres > 0)) return null;
  const ref = shapes.find((s): s is Extract<Shape, { kind: 'line' }> => s.kind === 'line' && !!s.reference);
  if (!ref) return null;
  const px = distPx(ref.a, ref.b);
  if (px < 10) return null; // too short to be meaningful
  return referenceMetres / px;
}

/** Length in metres (2 decimals) or null when not calibrated. */
export function lineMetres(s: Extract<Shape, { kind: 'line' }>, mPerPx: number | null): number | null {
  if (mPerPx === null) return null;
  return Math.round(distPx(s.a, s.b) * mPerPx * 100) / 100;
}

export function formatMetres(m: number | null): string {
  if (m === null) return '';
  return `≈ ${m.toLocaleString('uk-UA', { maximumFractionDigits: 2 })} м`;
}
