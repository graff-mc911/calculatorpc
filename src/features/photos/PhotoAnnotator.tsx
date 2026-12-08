import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { ArrowUpRight, Check, Minus, Ruler, Type, Undo2, X } from 'lucide-react';
import { distPx, formatMetres, lineMetres, scaleFromReference, type Pt, type Shape } from '../../core/photo/measure';

type Tool = 'line' | 'reference' | 'arrow' | 'text';
const ACCENT = '#E99A44';
const REF = '#39B980';

type Props = {
  src: string;
  onSave: (annotatedPng: string, meta: { shapes: Shape[]; referenceMetres: number | null }) => void;
  onClose: () => void;
};

function drawAll(ctx: CanvasRenderingContext2D, img: HTMLImageElement, shapes: Shape[], k: number, mPerPx: number | null, draft?: Shape | null) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
  const lw = Math.max(2, ctx.canvas.width / 300);
  const font = Math.max(14, ctx.canvas.width / 35);
  const list = draft ? [...shapes, draft] : shapes;
  for (const s of list) {
    if (s.kind === 'text') {
      ctx.font = `600 ${font}px Inter, Arial, sans-serif`;
      ctx.lineWidth = font / 6;
      ctx.strokeStyle = 'rgba(0,0,0,.75)';
      ctx.strokeText(s.text, s.at.x * k, s.at.y * k);
      ctx.fillStyle = '#fff';
      ctx.fillText(s.text, s.at.x * k, s.at.y * k);
      continue;
    }
    const a = { x: s.a.x * k, y: s.a.y * k };
    const b = { x: s.b.x * k, y: s.b.y * k };
    const color = s.kind === 'line' && s.reference ? REF : ACCENT;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const head = lw * 5;
    const ends = s.kind === 'arrow' ? [b] : [a, b];
    for (const p of ends) {
      const dir = p === a ? ang + Math.PI : ang;
      if (s.kind === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - head * Math.cos(dir - 0.4), p.y - head * Math.sin(dir - 0.4));
        ctx.lineTo(p.x - head * Math.cos(dir + 0.4), p.y - head * Math.sin(dir + 0.4));
        ctx.closePath();
        ctx.fill();
      } else {
        // dimension ticks
        ctx.beginPath();
        ctx.moveTo(p.x + head * 0.6 * Math.cos(ang + Math.PI / 2), p.y + head * 0.6 * Math.sin(ang + Math.PI / 2));
        ctx.lineTo(p.x - head * 0.6 * Math.cos(ang + Math.PI / 2), p.y - head * 0.6 * Math.sin(ang + Math.PI / 2));
        ctx.stroke();
      }
    }
    if (s.kind === 'line') {
      const label = s.reference ? `еталон ${mPerPx ? formatMetres(lineMetres(s, mPerPx)).replace('≈ ', '') : ''}`.trim() : formatMetres(lineMetres(s, mPerPx));
      if (label) {
        ctx.font = `700 ${font}px Inter, Arial, sans-serif`;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2 - lw * 3;
        const w = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(20,22,24,.8)';
        ctx.fillRect(mx - w / 2 - 6, my - font, w + 12, font + 8);
        ctx.fillStyle = color;
        ctx.fillText(label, mx - w / 2, my);
      }
    }
  }
}

/** Draw dimension lines, arrows and notes on a photo; calibrate with a reference line of known length. */
export default function PhotoAnnotator({ src, onSave, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [tool, setTool] = useState<Tool>('line');
  const [refMetres, setRefMetres] = useState('');
  const [text, setText] = useState('');
  const [k, setK] = useState(1); // canvas px per image px
  const refM = Number(refMetres.replace(',', '.'));
  const mPerPx = scaleFromReference(shapes, Number.isFinite(refM) && refM > 0 ? refM : null);
  const hasRef = shapes.some((s) => s.kind === 'line' && s.reference);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      const c = canvasRef.current!;
      const maxW = Math.min(c.parentElement!.clientWidth, 900);
      const scale = maxW / img.naturalWidth;
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      setK(scale);
    };
    img.src = src;
  }, [src]);

  useEffect(() => {
    const c = canvasRef.current;
    if (c && imgRef.current) drawAll(c.getContext('2d')!, imgRef.current, shapes, k, mPerPx, draft);
  }, [shapes, draft, k, mPerPx]);

  const toImg = useCallback(
    (e: PointerEvent<HTMLCanvasElement>): Pt => {
      const r = e.currentTarget.getBoundingClientRect();
      const sx = e.currentTarget.width / r.width;
      return { x: ((e.clientX - r.left) * sx) / k, y: ((e.clientY - r.top) * sx) / k };
    },
    [k],
  );

  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = toImg(e);
    if (tool === 'text') {
      if (text.trim()) setShapes((s) => [...s, { kind: 'text', at: p, text: text.trim().slice(0, 60) }]);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraft(tool === 'arrow' ? { kind: 'arrow', a: p, b: p } : { kind: 'line', a: p, b: p, reference: tool === 'reference' });
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!draft || draft.kind === 'text') return;
    setDraft({ ...draft, b: toImg(e) });
  };
  const up = () => {
    if (!draft || draft.kind === 'text') return;
    if (distPx(draft.a, draft.b) * k > 8) {
      setShapes((s) => {
        const base = draft.kind === 'line' && draft.reference ? s.filter((x) => !(x.kind === 'line' && x.reference)) : s;
        return [...base, draft];
      });
      if (draft.kind === 'line' && draft.reference) setTool('line');
    }
    setDraft(null);
  };

  const save = () => {
    const img = imgRef.current;
    if (!img) return;
    const maxSide = 2400;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    drawAll(c.getContext('2d')!, img, shapes, scale, mPerPx);
    onSave(c.toDataURL('image/png'), { shapes, referenceMetres: mPerPx ? refM : null });
  };

  const tools: Array<{ id: Tool; label: string; Icon: typeof Minus }> = [
    { id: 'reference', label: 'Еталон', Icon: Ruler },
    { id: 'line', label: 'Розмір', Icon: Minus },
    { id: 'arrow', label: 'Стрілка', Icon: ArrowUpRight },
    { id: 'text', label: 'Текст', Icon: Type },
  ];

  return (
    <div className="fixed inset-0 z-[70] flex flex-col" style={{ background: 'var(--m-bg)' }} role="dialog" aria-label="Розмітка фото">
      <div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: '1px solid var(--m-line)' }}>
        <button type="button" className="w-11 h-11 flex items-center justify-center border-0 bg-transparent" style={{ color: 'var(--m-text)' }} onClick={onClose} aria-label="Закрити"><X /></button>
        <b className="flex-1" style={{ color: 'var(--m-text)' }}>Розмітка</b>
        <button type="button" className="w-11 h-11 flex items-center justify-center border-0 bg-transparent" style={{ color: 'var(--m-text)' }} onClick={() => setShapes((s) => s.slice(0, -1))} disabled={!shapes.length} aria-label="Скасувати дію"><Undo2 /></button>
        <button type="button" className="m-btn m-btn--accent" style={{ width: 'auto', minHeight: 44 }} onClick={save}><Check size={18} /> Готово</button>
      </div>
      <div className="flex gap-1 p-2 overflow-x-auto">
        {tools.map(({ id, label, Icon }) => (
          <button key={id} type="button" onClick={() => setTool(id)} aria-pressed={tool === id}
            className="min-h-[44px] px-3 rounded-xl text-[14px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer shrink-0"
            style={tool === id ? { background: 'var(--m-accent)', color: 'var(--m-on-accent)', borderColor: 'var(--m-accent)' } : { background: 'var(--m-card)', color: 'var(--m-text)', borderColor: 'var(--m-line)' }}>
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>
      <div className="px-3 pb-2 text-[13px]" style={{ color: 'var(--m-muted)' }}>
        {tool === 'reference' ? (
          'Проведіть лінію по предмету відомого розміру (двері 2,0 м, плитка 0,6 м, рулетка).'
        ) : tool === 'text' ? (
          <input className="m-input" style={{ minHeight: 40 }} placeholder="Текст, потім торкніться фото" value={text} maxLength={60} onChange={(e) => setText(e.target.value)} />
        ) : hasRef ? (
          <label className="flex items-center gap-2">
            Еталон, м:
            <input className="m-input" style={{ minHeight: 40, width: 100 }} inputMode="decimal" value={refMetres} onChange={(e) => setRefMetres(e.target.value)} placeholder="2,0" />
            {mPerPx ? <span style={{ color: REF }}>калібровано</span> : null}
          </label>
        ) : (
          'Без еталона довжини не показуються: розмір за фото без калібрування неточний.'
        )}
      </div>
      <div className="flex-1 overflow-auto px-3 pb-3">
        <canvas ref={canvasRef} className="block max-w-full touch-none rounded-lg" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDraft(null)} />
        {mPerPx ? <p className="text-[12px] mt-2" style={{ color: 'var(--m-muted)' }}>Довжини приблизні: точні лише для ліній у тій самій площині, що й еталон. Для кошторису перевірте рулеткою.</p> : null}
      </div>
    </div>
  );
}
