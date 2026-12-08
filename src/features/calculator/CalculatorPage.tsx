import { useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Calculator as CalcIcon,
  Camera,
  FileText,
  ImagePlus,
  Mic,
  MicOff,
  PencilRuler,
  Ruler,
  Save,
  Share2,
  Sparkles,
  X,
  PenLine,
  Download,
} from 'lucide-react';
import { calculate } from '../../core/calc/engine';
import { FIELD_DEFS, WORK_LIST, WORKS } from '../../core/calc/works';
import type { CalcResult, FieldKey, Values, WorkType } from '../../core/calc/types';
import { formatCents, toCents } from '../../core/money';
import { askAi, fileToDataUrl, AiError, type AiResult } from '../ai/aiClient';
import { useVoiceInput } from './useVoiceInput';
import { buildEstimatePdf, type EstimateCompany } from './estimatePdf';
import { shareOrDownloadPdf } from '../../lib/shareInvoice';
import { addWorkItem, listProjects, type Project } from '../../lib/projectsApi';
import { unitToStorage } from '../../lib/calcTemplates';
import { supabase } from '../../lib/supabase';
import { useToastContext } from '../../contexts/ToastContext';
import PhotoAnnotator from '../photos/PhotoAnnotator';
import { roomPlanSvg } from '../../core/drawing/roomPlan';
import { dataUrlToBlob, StorageNotReadyError, uploadProjectFile } from '../../lib/projectFiles';

const POPULAR: WorkType[] = ['screed', 'tiling', 'painting', 'plaster', 'drywall', 'flooring', 'concrete', 'masonry'];
const MAX_PHOTOS = 4;

type Photo = { name: string; dataUrl: string; annotated?: string };
type Estimate = { key: FieldKey; value: number; unit: string };

/** Parse "4,20" / "4.2" → 4.2; empty → undefined. */
function num(s: string | undefined): number | undefined {
  if (s === undefined || s.trim() === '') return undefined;
  const n = Number(s.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

/** Convert AI-reported unit to the unit our field uses. */
function toFieldUnit(key: FieldKey, value: number, unit: string): number {
  const u = unit.trim().toLowerCase();
  if (key === 'thickness') {
    if (u === 'mm' || u === 'мм') return value / 10;
    if (u === 'm' || u === 'м') return value * 100;
    return value;
  }
  if (['length', 'width', 'height', 'perimeter'].includes(key)) {
    if (u === 'cm' || u === 'см') return value / 100;
    if (u === 'mm' || u === 'мм') return value / 1000;
  }
  return value;
}

const FIELD_KEYS = new Set(Object.keys(FIELD_DEFS));
const fmt = (n: number) => n.toLocaleString('uk-UA', { maximumFractionDigits: 3 });

export default function CalculatorPage() {
  const qc = useQueryClient();
  const { showSuccess, showError } = useToastContext();
  const [workType, setWorkType] = useState<WorkType | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [raw, setRaw] = useState<Partial<Record<FieldKey, string>>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [aiInfo, setAiInfo] = useState<Pick<AiResult, 'summary' | 'visible_elements' | 'safety_flags'> | null>(null);
  const [missing, setMissing] = useState<{ key: FieldKey; label: string; question?: string }[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [result, setResult] = useState<CalcResult | null>(null);
  const [busy, setBusy] = useState<'' | 'ai' | 'pdf' | 'save'>('');
  const [error, setError] = useState('');
  const [projectId, setProjectId] = useState('');
  const [annotating, setAnnotating] = useState<number | null>(null);
  const dimsRef = useRef<HTMLDivElement>(null);
  const describeRef = useRef<HTMLTextAreaElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const drawingRef = useRef<HTMLInputElement>(null);

  const appendText = useCallback((t: string) => setDescription((d) => (d ? `${d} ${t}` : t).slice(0, 2000)), []);
  const voice = useVoiceInput('uk-UA', appendText);

  const { data: projects = [] } = useQuery({ queryKey: ['projects-for-calc'], queryFn: listProjects, retry: false });

  const spec = workType ? WORKS[workType] : null;

  const values: Values = useMemo(() => {
    const v: Values = {};
    for (const [k, s] of Object.entries(raw)) {
      const n = num(s);
      if (n !== undefined) v[k as FieldKey] = n;
    }
    return v;
  }, [raw]);

  const priceCents = useMemo(() => {
    const p: Record<string, number> = {};
    for (const [id, s] of Object.entries(prices)) {
      const c = toCents(s);
      if (c !== null && c >= 0) p[id] = c;
    }
    return p;
  }, [prices]);

  const schemaSvg = useMemo(() => {
    if (!result || !spec) return null;
    try {
      if (spec.surface === 'floor' && values.length && values.width)
        return roomPlanSvg({ length: values.length, width: values.width, height: values.height, title: spec.label });
      if (spec.surface === 'wall' && values.length && values.height)
        return roomPlanSvg({ length: values.length, width: values.height, title: `${spec.label}: стіна ${values.length} × ${values.height} м` });
    } catch {
      return null;
    }
    return null;
  }, [result, spec, values]);

  const runLocal = (wt: WorkType, v: Values) => {
    const bad = Object.entries(v).filter(([, n]) => Number.isNaN(n));
    if (bad.length) {
      setFieldErrors(Object.fromEntries(bad.map(([k]) => [k, 'Введіть число'])));
      setResult(null);
      return false;
    }
    const out = calculate(wt, v, priceCents);
    if (out.ok) {
      setResult(out.result);
      setMissing([]);
      setFieldErrors({});
      return true;
    }
    setResult(null);
    setFieldErrors(Object.fromEntries(out.errors.map((e) => [e.key, e.message])));
    setMissing((prev) => out.missing.map((m) => ({ ...m, question: prev.find((p) => p.key === m.key)?.question })));
    return false;
  };

  const onCalculate = async () => {
    setError('');
    // 1. Enough numbers already? Pure code, no paid AI call.
    if (workType && !description.trim() && photos.length === 0) {
      runLocal(workType, values);
      return;
    }
    if (workType && runLocal(workType, values) && !photos.length) return;
    if (!description.trim() && photos.length === 0) {
      setError('Оберіть вид робіт і введіть розміри, або опишіть завдання чи додайте фото');
      return;
    }
    // 2. Ask AI to understand the task; it returns dimensions with their source and what is missing.
    setBusy('ai');
    try {
      const ai = await askAi({
        mode: photos.length ? 'photo' : 'calculator',
        text: [workType ? `Вид робіт: ${WORKS[workType].label}.` : '', description].join(' ').trim(),
        images: photos.map((p) => p.dataUrl),
        language: 'uk',
      });
      const wt = (workType || (ai.work_type && ai.work_type in WORKS ? (ai.work_type as WorkType) : null)) as WorkType | null;
      if (!wt) {
        setError(ai.summary || 'Не вдалося визначити вид робіт — оберіть його зі списку');
        return;
      }
      setWorkType(wt);
      const next = { ...raw };
      const est: Estimate[] = [];
      for (const inp of ai.inputs) {
        if (!FIELD_KEYS.has(inp.key)) continue;
        const key = inp.key as FieldKey;
        const val = toFieldUnit(key, inp.value, inp.unit);
        if (inp.source === 'user') {
          if (!next[key]) next[key] = String(val);
        } else est.push({ key, value: val, unit: FIELD_DEFS[key].unit });
      }
      setRaw(next);
      setEstimates(est);
      setAiInfo({ summary: ai.summary, visible_elements: ai.visible_elements, safety_flags: ai.safety_flags });
      const v: Values = {};
      for (const [k, s] of Object.entries(next)) {
        const n = num(s);
        if (n !== undefined && !Number.isNaN(n)) v[k as FieldKey] = n;
      }
      const okLocal = runLocal(wt, v);
      if (!okLocal) {
        setMissing((m) =>
          m.map((x) => ({ ...x, question: ai.missing.find((q) => q.key === x.key)?.question || x.question })),
        );
      }
    } catch (e) {
      setError(e instanceof AiError ? e.message : 'Помилка. Спробуйте ще раз');
    } finally {
      setBusy('');
    }
  };

  const acceptEstimate = (e: Estimate) => {
    setRaw((r) => ({ ...r, [e.key]: String(Math.round(e.value * 100) / 100) }));
    setEstimates((list) => list.filter((x) => x !== e));
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setError('');
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) return setError(`Максимум ${MAX_PHOTOS} фото`);
    const list = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, room);
    try {
      const added = await Promise.all(list.map(async (f) => ({ name: f.name, dataUrl: await fileToDataUrl(f) })));
      setPhotos((p) => [...p, ...added]);
    } catch {
      setError('Не вдалося прочитати фото');
    }
  };

  const company = async (): Promise<EstimateCompany | null> => {
    const { data: s } = await supabase.auth.getSession();
    if (!s.session) return null;
    const { data } = await supabase.from('company_profile').select('*').eq('user_id', s.session.user.id).maybeSingle();
    if (!data) return null;
    return {
      company_name: data.company_name,
      company_address: data.company_address || data.address,
      company_phone: data.company_phone || data.phone,
      company_email: data.company_email || data.email,
      company_tax_number: data.company_tax_number || data.tax_number,
    };
  };

  const makePdf = async (share: boolean) => {
    if (!result) return;
    setBusy('pdf');
    try {
      const blob = await buildEstimatePdf(result, { company: await company() });
      const fileName = `koshtorys-${result.workType}-${new Date().toISOString().slice(0, 10)}.pdf`;
      if (share) {
        const how = await shareOrDownloadPdf({ blob, fileName, title: 'Кошторис MAISTRO' });
        if (how === 'downloaded') showSuccess('Поширення недоступне — файл завантажено');
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch {
      showError('Не вдалося створити PDF');
    } finally {
      setBusy('');
    }
  };

  const saveToProject = async () => {
    if (!result || !projectId) return;
    setBusy('save');
    try {
      const group = `${WORKS[result.workType].label} · ${new Date().toLocaleDateString('uk-UA')}`;
      const laborPrice = result.laborQuantity ? result.laborCents / 100 / result.laborQuantity : 0;
      await addWorkItem({
        project_id: projectId,
        title: WORKS[result.workType].label,
        category: result.workType,
        group_key: group,
        quantity: result.laborQuantity,
        unit: unitToStorage(result.laborUnit === 'м²' ? 'm²' : result.laborUnit),
        unit_price: Math.round(laborPrice * 100) / 100,
      });
      for (const m of result.materials) {
        await addWorkItem({
          project_id: projectId,
          title: m.packs !== undefined ? `${m.name} (${m.packLabel})` : m.name,
          category: 'materials',
          group_key: group,
          quantity: m.packs ?? m.quantity,
          unit: m.packs !== undefined ? 'уп.' : m.unit,
          unit_price: m.unitPriceCents / 100,
        });
      }
      let filesNote = '';
      try {
        for (const p of photos) {
          const orig = await uploadProjectFile({ blob: dataUrlToBlob(p.dataUrl), projectId, category: 'photo', originalName: p.name });
          if (p.annotated) {
            await uploadProjectFile({ blob: dataUrlToBlob(p.annotated), projectId, category: 'photo_annotated', originalName: `розмітка-${p.name}`, derivedFrom: orig.id });
          }
        }
        if (schemaSvg) {
          await uploadProjectFile({ blob: new Blob([schemaSvg], { type: 'image/svg+xml' }), projectId, category: 'drawing', originalName: `схема-${result.workType}.svg` });
        }
      } catch (e) {
        filesNote = e instanceof StorageNotReadyError ? ' (фото не збережено: сховище ще не налаштовано)' : ' (фото не вдалося зберегти)';
      }
      await qc.invalidateQueries({ queryKey: ['projects'] });
      if (filesNote) showError(`Розрахунок збережено${filesNote}`);
      else showSuccess('Збережено в об’єкт');
    } catch {
      showError('Не вдалося зберегти');
    } finally {
      setBusy('');
    }
  };

  const reset = () => {
    setRaw({});
    setPrices({});
    setResult(null);
    setMissing([]);
    setEstimates([]);
    setAiInfo(null);
    setFieldErrors({});
  };

  const workChoices = showAll ? WORK_LIST : WORK_LIST.filter((w) => POPULAR.includes(w.id) || w.id === workType);

  return (
    <div className="cpc-page flex flex-col gap-3 pb-6">
      <div className="flex items-center justify-between pt-1">
        <h1 className="text-[22px] font-bold" style={{ color: 'var(--m-text)' }}>Калькулятор</h1>
        <Link to="/calculator/quick" className="text-[13px] no-underline" style={{ color: 'var(--m-accent)' }}>
          За прайсом →
        </Link>
      </div>

      {/* Input methods */}
      <div className="grid grid-cols-3 gap-2">
        <button type="button" className="m-action" onClick={() => cameraRef.current?.click()}><Camera size={24} /><span>Зробити фото</span></button>
        <button type="button" className="m-action" onClick={() => uploadRef.current?.click()}><ImagePlus size={24} /><span>Завантажити фото</span></button>
        <button type="button" className="m-action" onClick={() => drawingRef.current?.click()}><PencilRuler size={24} /><span>Додати креслення</span></button>
        <button type="button" className="m-action" onClick={() => dimsRef.current?.scrollIntoView({ behavior: 'smooth' })}><Ruler size={24} /><span>Ввести розміри</span></button>
        <button type="button" className="m-action" onClick={() => describeRef.current?.focus()}><FileText size={24} /><span>Описати завдання</span></button>
        <button
          type="button"
          className="m-action"
          onClick={voice.toggle}
          disabled={!voice.supported}
          title={voice.supported ? undefined : 'Голосове введення недоступне в цьому браузері'}
          aria-pressed={voice.listening}
          style={voice.listening ? { borderColor: 'var(--m-danger)', color: 'var(--m-danger)' } : !voice.supported ? { opacity: 0.45 } : undefined}
        >
          {voice.listening ? <MicOff size={24} /> : <Mic size={24} />}
          <span>{voice.listening ? 'Зупинити' : 'Голосове введення'}</span>
        </button>
      </div>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} />
      <input ref={uploadRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} />
      <input ref={drawingRef} type="file" accept="image/*" hidden onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} />
      {voice.error ? <div className="m-alert">{voice.error}</div> : null}

      {photos.length ? (
        <div className="flex gap-2 overflow-x-auto">
          {photos.map((p, i) => (
            <div key={i} className="relative shrink-0">
              <img src={p.annotated || p.dataUrl} alt={p.name} className="w-24 h-24 object-cover rounded-xl" />
              <button type="button" onClick={() => setAnnotating(i)} className="absolute bottom-1 left-1 right-1 min-h-[28px] rounded-lg text-[11px] font-semibold border-0 inline-flex items-center justify-center gap-1" style={{ background: 'rgba(0,0,0,.65)', color: '#fff' }}>
                <PenLine size={12} /> {p.annotated ? 'Змінити' : 'Розмітка'}
              </button>
              <button type="button" aria-label="Прибрати фото" onClick={() => setPhotos((l) => l.filter((_, j) => j !== i))}
                className="absolute top-1 right-1 w-7 h-7 rounded-full flex items-center justify-center border-0" style={{ background: 'rgba(0,0,0,.6)', color: '#fff' }}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {annotating !== null && photos[annotating] ? (
        <PhotoAnnotator
          src={photos[annotating].dataUrl}
          onClose={() => setAnnotating(null)}
          onSave={(png) => {
            setPhotos((l) => l.map((p, j) => (j === annotating ? { ...p, annotated: png } : p)));
            setAnnotating(null);
          }}
        />
      ) : null}

      <label className="block">
        <span className="m-label">Опис робіт</span>
        <textarea
          ref={describeRef}
          className="m-input py-3 min-h-[88px]"
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Напр.: стяжка підлоги 4,2 × 3,6 м, товщина 5 см"
        />
        <span className="block text-right text-[11px] cpc-muted">{description.length}/2000</span>
      </label>

      {/* Work type */}
      <div>
        <span className="m-label">Вид робіт</span>
        <div className="flex flex-wrap gap-2">
          {workChoices.map((w) => (
            <button key={w.id} type="button" onClick={() => { setWorkType(w.id); setResult(null); setMissing([]); }}
              className="min-h-[40px] px-3 rounded-full text-[14px] border cursor-pointer"
              style={workType === w.id ? { background: 'var(--m-accent)', borderColor: 'var(--m-accent)', color: 'var(--m-on-accent)' } : { background: 'var(--m-card)', borderColor: 'var(--m-line)', color: 'var(--m-text)' }}>
              {w.label}
            </button>
          ))}
          <button type="button" onClick={() => setShowAll((s) => !s)} className="min-h-[40px] px-3 rounded-full text-[14px] border-0 bg-transparent cursor-pointer" style={{ color: 'var(--m-accent)' }}>
            {showAll ? 'Менше' : `Усі (${WORK_LIST.length})`}
          </button>
        </div>
      </div>

      {/* Dynamic dimension fields */}
      <div ref={dimsRef}>
        {spec ? (
          <div className="grid grid-cols-2 gap-3">
            {spec.fields.map((k) => {
              const d = FIELD_DEFS[k];
              const miss = missing.find((m) => m.key === k);
              return (
                <label key={k} className="block">
                  <span className="m-label">{d.label}, {d.unit}</span>
                  <input
                    className="m-input"
                    inputMode="decimal"
                    value={raw[k] ?? ''}
                    placeholder={k === 'waste_percent' ? String(spec.defaultWaste) : d.default !== undefined ? String(d.default) : ''}
                    onChange={(e) => setRaw((r) => ({ ...r, [k]: e.target.value }))}
                    style={miss || fieldErrors[k] ? { borderColor: 'var(--m-danger)' } : undefined}
                    aria-invalid={!!(miss || fieldErrors[k])}
                  />
                  {fieldErrors[k] ? <span className="block text-[12px] mt-1" style={{ color: 'var(--m-danger)' }}>{fieldErrors[k]}</span> : null}
                  {miss?.question ? <span className="block text-[12px] mt-1" style={{ color: 'var(--m-accent)' }}>{miss.question}</span> : null}
                </label>
              );
            })}
          </div>
        ) : null}
      </div>

      {missing.length ? (
        <div className="m-alert" role="status">
          Бракує даних: {missing.map((m) => m.label).join(', ')}. Розміри не вигадуємо — введіть їх.
        </div>
      ) : null}

      {aiInfo ? (
        <div className="m-hero text-[14px]" style={{ color: 'var(--m-text)' }}>
          <div className="flex items-center gap-2 mb-1"><Sparkles size={16} style={{ color: 'var(--m-accent)' }} /><b>Аналіз</b></div>
          <p>{aiInfo.summary}</p>
          {aiInfo.visible_elements.length ? <p className="cpc-muted text-[13px] mt-1">На фото: {aiInfo.visible_elements.join(', ')}</p> : null}
        </div>
      ) : null}

      {estimates.length ? (
        <div className="m-hero">
          <b className="block text-[14px] mb-2" style={{ color: 'var(--m-text)' }}>Припущення ШІ (не виміри)</b>
          {estimates.map((e, i) => (
            <div key={i} className="flex items-center justify-between gap-2 py-1">
              <span className="text-[14px]" style={{ color: 'var(--m-muted)' }}>{FIELD_DEFS[e.key].label} ≈ {fmt(Math.round(e.value * 100) / 100)} {e.unit}</span>
              <button type="button" className="text-[13px] px-3 min-h-[36px] rounded-lg border cursor-pointer" style={{ borderColor: 'var(--m-line)', color: 'var(--m-text)', background: 'transparent' }} onClick={() => acceptEstimate(e)}>
                Використати
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {error ? <div className="m-alert" role="alert">{error}</div> : null}

      <button type="button" className="m-btn m-btn--accent" onClick={() => void onCalculate()} disabled={busy !== ''}>
        <CalcIcon size={20} /> {busy === 'ai' ? 'Аналіз…' : 'Розрахувати'}
      </button>

      {result ? (
        <section className="flex flex-col gap-3" aria-label="Результат">
          <div className="grid grid-cols-3 gap-2">
            {result.area !== undefined ? <Stat label="Площа" value={`${fmt(result.area)} м²`} /> : null}
            {result.volume !== undefined ? <Stat label="Об’єм" value={`${fmt(result.volume)} м³`} /> : null}
            {result.perimeter !== undefined ? <Stat label="Периметр" value={`${fmt(result.perimeter)} м`} /> : null}
            <Stat label="Обсяг робіт" value={`${fmt(result.laborQuantity)} ${result.laborUnit}`} />
            <Stat label="Тривалість" value={`~${fmt(result.durationDays)} дн.`} />
            <Stat label="Запас" value={`${result.wastePercent}%`} />
          </div>

          {schemaSvg ? (
            <div className="m-hero">
              <div className="flex items-center justify-between mb-2">
                <b className="text-[14px]" style={{ color: 'var(--m-text)' }}>Схема</b>
                <button type="button" className="text-[13px] inline-flex items-center gap-1 border-0 bg-transparent cursor-pointer" style={{ color: 'var(--m-accent)' }}
                  onClick={() => { const url = URL.createObjectURL(new Blob([schemaSvg], { type: 'image/svg+xml' })); const a = document.createElement('a'); a.href = url; a.download = `skhema-${result.workType}.svg`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000); }}>
                  <Download size={14} /> SVG
                </button>
              </div>
              <img alt="Схема приміщення" className="w-full rounded-lg" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(schemaSvg)}`} />
            </div>
          ) : null}

          {result.materials.length ? (
            <div className="m-group">
              {result.materials.map((m) => (
                <div key={m.id} className="m-row" style={{ cursor: 'default', alignItems: 'flex-start' }}>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-medium">{m.name}</div>
                    <div className="text-[12px] cpc-muted">
                      {fmt(m.quantity)} {m.unit}{m.packs !== undefined ? ` → ${m.packs} × ${m.packLabel}` : ''}
                    </div>
                  </div>
                  <label className="w-24 shrink-0">
                    <span className="sr-only">Ціна за {m.packs !== undefined ? 'упаковку' : m.unit}</span>
                    <input className="m-input" style={{ minHeight: 40, fontSize: 15, padding: '0 8px' }} inputMode="decimal"
                      placeholder={m.packs !== undefined ? '€/уп.' : `€/${m.unit}`} value={prices[m.id] ?? ''}
                      onChange={(e) => setPrices((p) => ({ ...p, [m.id]: e.target.value }))}
                      onBlur={() => workType && runLocal(workType, values)} />
                  </label>
                  <b className="w-20 text-right tabular-nums text-[14px]">{formatCents(m.totalCents)}</b>
                </div>
              ))}
            </div>
          ) : null}

          <div className="m-group">
            <Row label="Матеріали" value={formatCents(result.materialsCents + result.materialsMarkupCents)} />
            <Row label="Роботи" value={formatCents(result.laborCents)} />
            <Row label="Загальний кошторис" value={formatCents(result.totalCents)} strong />
            <Row label="Очікуваний прибуток" value={formatCents(result.profitCents)} color="var(--m-success)" />
          </div>

          {result.warnings.length ? (
            <ul className="flex flex-col gap-1">
              {result.warnings.map((w) => (
                <li key={w} className="flex items-start gap-2 text-[13px]" style={{ color: w.startsWith('Потрібна') ? 'var(--m-danger)' : 'var(--m-muted)' }}>
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {w}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="m-btn" onClick={() => void makePdf(false)} disabled={busy !== ''}><FileText size={18} /> Кошторис PDF</button>
            <button type="button" className="m-btn" onClick={() => void makePdf(true)} disabled={busy !== ''}><Share2 size={18} /> Поділитися</button>
          </div>

          <div className="m-hero flex flex-col gap-2">
            <label className="block">
              <span className="m-label">Зберегти результат в об’єкт</span>
              <select className="m-input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">— оберіть об’єкт —</option>
                {(projects as Project[]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <button type="button" className="m-btn m-btn--accent" disabled={!projectId || busy !== ''} onClick={() => void saveToProject()}>
              <Save size={18} /> {busy === 'save' ? 'Збереження…' : 'Зберегти результат'}
            </button>
          </div>

          <button type="button" className="m-btn" onClick={reset}>Новий розрахунок</button>
        </section>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="m-hero" style={{ padding: 10 }}>
      <span className="block text-[11px] cpc-muted">{label}</span>
      <b className="block text-[15px] tabular-nums" style={{ color: 'var(--m-text)' }}>{value}</b>
    </div>
  );
}

function Row({ label, value, strong, color }: { label: string; value: string; strong?: boolean; color?: string }) {
  return (
    <div className="m-row" style={{ cursor: 'default' }}>
      <span className="flex-1" style={strong ? { fontWeight: 700 } : undefined}>{label}</span>
      <b className="tabular-nums" style={{ color: color || 'var(--m-text)', fontSize: strong ? 18 : 15 }}>{value}</b>
    </div>
  );
}
