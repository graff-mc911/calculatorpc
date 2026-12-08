/**
 * Technical sketch generator (pure SVG string, no DOM): floor plan with dimension lines,
 * optional wall height. Used for estimates and the calculator result.
 */
export type RoomPlanInput = { length: number; width: number; height?: number; title?: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const m = (n: number) => `${n.toLocaleString('uk-UA', { maximumFractionDigits: 2 })} м`;

export function roomPlanSvg({ length, width, height, title }: RoomPlanInput): string {
  if (!(length > 0) || !(width > 0)) throw new Error('length and width must be positive');
  const W = 420;
  const H = 320;
  const pad = 60;
  const scale = Math.min((W - 2 * pad) / length, (H - 2 * pad - (title ? 20 : 0)) / width);
  const rw = length * scale;
  const rh = width * scale;
  const x0 = (W - rw) / 2;
  const y0 = (H - rh) / 2 + (title ? 10 : 0);
  const area = Math.round(length * width * 100) / 100;
  const perim = Math.round(2 * (length + width) * 100) / 100;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Inter, Arial, sans-serif">`,
    `<rect width="${W}" height="${H}" fill="#ffffff"/>`,
    title ? `<text x="${W / 2}" y="24" text-anchor="middle" font-size="14" font-weight="700" fill="#141618">${esc(title)}</text>` : '',
    `<rect x="${x0}" y="${y0}" width="${rw}" height="${rh}" fill="#f4f5f7" stroke="#141618" stroke-width="4"/>`,
    // length dimension (bottom)
    `<line x1="${x0}" y1="${y0 + rh + 22}" x2="${x0 + rw}" y2="${y0 + rh + 22}" stroke="#e99a44" stroke-width="1.5" marker-start="url(#a)" marker-end="url(#a)"/>`,
    `<text x="${x0 + rw / 2}" y="${y0 + rh + 40}" text-anchor="middle" font-size="13" fill="#141618">${m(length)}</text>`,
    // width dimension (left)
    `<line x1="${x0 - 22}" y1="${y0}" x2="${x0 - 22}" y2="${y0 + rh}" stroke="#e99a44" stroke-width="1.5" marker-start="url(#a)" marker-end="url(#a)"/>`,
    `<text x="${x0 - 30}" y="${y0 + rh / 2}" text-anchor="middle" font-size="13" fill="#141618" transform="rotate(-90 ${x0 - 30} ${y0 + rh / 2})">${m(width)}</text>`,
    `<text x="${x0 + rw / 2}" y="${y0 + rh / 2 - 4}" text-anchor="middle" font-size="13" font-weight="600" fill="#141618">S = ${area.toLocaleString('uk-UA')} м²</text>`,
    `<text x="${x0 + rw / 2}" y="${y0 + rh / 2 + 14}" text-anchor="middle" font-size="11" fill="#5f6670">P = ${perim.toLocaleString('uk-UA')} м${height ? ` · h = ${m(height)}` : ''}</text>`,
    `<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#e99a44"/></marker></defs>`,
    '</svg>',
  ];
  return parts.filter(Boolean).join('');
}
