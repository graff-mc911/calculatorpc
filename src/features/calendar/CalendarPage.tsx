import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useToastContext } from '../../contexts/ToastContext';
import {
  MONTHS_GEN_UK,
  MONTHS_UK,
  formatDateUk,
  WEEKDAYS_UK,
  addMonths,
  groupByDate,
  inSpan,
  isIsoDate,
  monthGrid,
  parseIsoDate,
  toIsoDate,
  type IsoDate,
} from '../../core/calendar/month';
import { statusLabel, isActiveStatus } from '../../core/projects/status';
import {
  CalendarNotReadyError,
  EVENT_KINDS,
  EVENT_KIND_LABEL,
  createEvent,
  listEvents,
  setEventDone,
  trashEvent,
  updateEvent,
  validateEvent,
  type CalendarEvent,
  type CalendarEventInput,
  type EventKind,
} from '../../lib/calendarApi';
import { listProjects, type Project } from '../../lib/projectsApi';

type Draft = CalendarEventInput & { id?: string };

const emptyDraft = (date: IsoDate, projectId: string | null): Draft => ({
  title: '',
  kind: 'work',
  event_date: date,
  start_time: '',
  end_time: '',
  project_id: projectId,
  notes: '',
});

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '');

/** Calendar of work: month grid, day agenda, events linked to objects, object date spans. */
export default function CalendarPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { showSuccess, showError } = useToastContext();
  const [params] = useSearchParams();
  const today = toIsoDate(new Date());
  const initialDate = params.get('date') && isIsoDate(params.get('date')!) ? params.get('date')! : today;
  const presetProject = params.get('project');

  const [selected, setSelected] = useState<IsoDate>(initialDate);
  const [view, setView] = useState(() => {
    const d = parseIsoDate(initialDate);
    return { year: d.getFullYear(), month0: d.getMonth() };
  });
  const [draft, setDraft] = useState<Draft | null>(() =>
    presetProject ? emptyDraft(initialDate, presetProject) : null
  );
  const [formError, setFormError] = useState<string | null>(null);

  const weeks = useMemo(() => monthGrid(view.year, view.month0), [view]);
  const from = weeks[0][0].date;
  const to = weeks[5][6].date;

  const eventsQ = useQuery({
    queryKey: ['calendar-events', from, to],
    queryFn: () => listEvents(from, to),
    retry: (n, e) => !(e instanceof CalendarNotReadyError) && n < 2,
  });
  const projectsQ = useQuery({ queryKey: ['projects'], queryFn: listProjects });

  const notReady = eventsQ.error instanceof CalendarNotReadyError;
  const events = eventsQ.data ?? [];
  const byDate = useMemo(() => groupByDate(events), [events]);
  const projects: Project[] = projectsQ.data ?? [];
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const datedProjects = useMemo(
    () => projects.filter((p) => p.start_date && !p.deleted_at && p.status !== 'archived'),
    [projects]
  );

  const invalidate = () => qc.invalidateQueries({ queryKey: ['calendar-events'] });

  const saveMut = useMutation({
    mutationFn: async (d: Draft) => (d.id ? updateEvent(d.id, d) : createEvent(d)),
    onSuccess: (ev) => {
      showSuccess('Подію збережено');
      setDraft(null);
      setSelected(ev.event_date);
      invalidate();
    },
    onError: (e) =>
      showError(e instanceof CalendarNotReadyError ? 'Календар ще не підключено до бази' : (e as Error).message),
  });
  const doneMut = useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) => setEventDone(id, done),
    onSuccess: invalidate,
    onError: (e) => showError((e as Error).message),
  });
  const trashMut = useMutation({
    mutationFn: (id: string) => trashEvent(id),
    onSuccess: () => {
      showSuccess('Подію переміщено в кошик');
      invalidate();
    },
    onError: (e) => showError((e as Error).message),
  });

  const submit = () => {
    if (!draft) return;
    const msg = validateEvent(draft);
    setFormError(msg);
    if (!msg) saveMut.mutate(draft);
  };

  const dayEvents = byDate.get(selected) ?? [];
  const dayObjects = datedProjects.filter((p) => inSpan(selected, p.start_date ?? null, p.end_date ?? null));
  const sel = parseIsoDate(selected);

  const shiftMonth = (delta: number) => setView((v) => addMonths(v.year, v.month0, delta));

  return (
    <div className="cpc-page flex flex-col gap-3 pb-6">
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => navigate('/projects')}
          className="w-11 h-11 flex items-center justify-center rounded-xl border-0 cursor-pointer"
          style={{ background: 'var(--m-card)', color: 'var(--m-text)' }}
          aria-label="Назад до об’єктів"
        >
          <ArrowLeft size={18} />
        </button>
        <h1 className="text-[22px] font-bold flex-1" style={{ color: 'var(--m-text)' }}>
          Календар
        </h1>
        <button
          type="button"
          className="m-btn m-btn--accent !w-auto !min-h-[44px]"
          onClick={() => {
            setFormError(null);
            setDraft(emptyDraft(selected, presetProject));
          }}
          disabled={notReady}
        >
          <Plus size={18} /> Подія
        </button>
      </div>

      {notReady && (
        <div className="m-alert" role="alert">
          Календар запрацює після застосування міграції бази «objects_workflow_calendar». Дати об’єктів
          показуються, коли вони збережені.
        </div>
      )}

      <div className="cpc-card">
        <div className="flex items-center justify-between mb-2">
          <button
            type="button"
            className="w-10 h-10 flex items-center justify-center rounded-lg border-0 cursor-pointer"
            style={{ background: 'var(--m-bg)', color: 'var(--m-text)' }}
            onClick={() => shiftMonth(-1)}
            aria-label="Попередній місяць"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="text-[16px] font-semibold border-0 bg-transparent cursor-pointer"
            style={{ color: 'var(--m-text)' }}
            onClick={() => {
              const d = new Date();
              setView({ year: d.getFullYear(), month0: d.getMonth() });
              setSelected(today);
            }}
            title="Сьогодні"
          >
            {MONTHS_UK[view.month0]} {view.year}
          </button>
          <button
            type="button"
            className="w-10 h-10 flex items-center justify-center rounded-lg border-0 cursor-pointer"
            style={{ background: 'var(--m-bg)', color: 'var(--m-text)' }}
            onClick={() => shiftMonth(1)}
            aria-label="Наступний місяць"
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-[11px] cpc-muted mb-1">
          {WEEKDAYS_UK.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0.5" role="grid" aria-label="Дні місяця">
          {weeks.flat().map(({ date, inMonth }) => {
            const evs = byDate.get(date) ?? [];
            const hasObject = datedProjects.some((p) => inSpan(date, p.start_date ?? null, p.end_date ?? null));
            const isSel = date === selected;
            return (
              <button
                key={date}
                type="button"
                role="gridcell"
                aria-selected={isSel}
                aria-label={`${parseIsoDate(date).getDate()} ${MONTHS_GEN_UK[parseIsoDate(date).getMonth()]}${evs.length ? `, подій: ${evs.length}` : ''}`}
                data-date={date}
                onClick={() => setSelected(date)}
                className="h-11 rounded-lg border-0 cursor-pointer flex flex-col items-center justify-center gap-0.5"
                style={{
                  background: isSel ? 'var(--m-accent)' : hasObject ? 'var(--m-bg)' : 'transparent',
                  color: isSel ? 'var(--m-on-accent)' : inMonth ? 'var(--m-text)' : 'var(--m-muted)',
                  opacity: inMonth ? 1 : 0.5,
                  outline: date === today && !isSel ? '1px solid var(--m-accent)' : 'none',
                }}
              >
                <span className="text-[14px] font-medium leading-none">{parseIsoDate(date).getDate()}</span>
                <span className="flex gap-0.5 h-1.5">
                  {evs.slice(0, 3).map((e) => (
                    <i
                      key={e.id}
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ background: isSel ? 'var(--m-on-accent)' : e.done ? 'var(--m-muted)' : 'var(--m-success)' }}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <h2 className="text-[16px] font-semibold" style={{ color: 'var(--m-text)' }}>
        {sel.getDate()} {MONTHS_GEN_UK[sel.getMonth()]}, {WEEKDAYS_UK[(sel.getDay() + 6) % 7]}
      </h2>

      {draft && (
        <div className="cpc-card flex flex-col gap-2.5" aria-label="Форма події">
          <div>
            <label className="m-label" htmlFor="ev-title">Назва</label>
            <input
              id="ev-title"
              className="m-input"
              value={draft.title}
              maxLength={200}
              placeholder="Напр. Замір кухні"
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="m-label" htmlFor="ev-kind">Тип</label>
              <select
                id="ev-kind"
                className="m-input"
                value={draft.kind}
                onChange={(e) => setDraft({ ...draft, kind: e.target.value as EventKind })}
              >
                {EVENT_KINDS.map((k) => (
                  <option key={k} value={k}>{EVENT_KIND_LABEL[k]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="m-label" htmlFor="ev-date">Дата</label>
              <input
                id="ev-date"
                type="date"
                className="m-input"
                value={draft.event_date}
                onChange={(e) => setDraft({ ...draft, event_date: e.target.value })}
              />
            </div>
            <div>
              <label className="m-label" htmlFor="ev-start">Початок</label>
              <input
                id="ev-start"
                type="time"
                className="m-input"
                value={draft.start_time ?? ''}
                onChange={(e) => setDraft({ ...draft, start_time: e.target.value })}
              />
            </div>
            <div>
              <label className="m-label" htmlFor="ev-end">Кінець</label>
              <input
                id="ev-end"
                type="time"
                className="m-input"
                value={draft.end_time ?? ''}
                onChange={(e) => setDraft({ ...draft, end_time: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="m-label" htmlFor="ev-project">Об’єкт</label>
            <select
              id="ev-project"
              className="m-input"
              value={draft.project_id ?? ''}
              onChange={(e) => setDraft({ ...draft, project_id: e.target.value || null })}
            >
              <option value="">— без об’єкта —</option>
              {projects
                .filter((p) => !p.deleted_at)
                .map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
            </select>
          </div>
          <div>
            <label className="m-label" htmlFor="ev-notes">Нотатка</label>
            <textarea
              id="ev-notes"
              className="m-input !min-h-[72px] py-3"
              maxLength={2000}
              value={draft.notes ?? ''}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            />
          </div>
          {formError && <div className="m-alert" role="alert">{formError}</div>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="m-btn" onClick={() => setDraft(null)}>
              Скасувати
            </button>
            <button
              type="button"
              className="m-btn m-btn--accent"
              disabled={saveMut.isPending}
              onClick={submit}
            >
              {saveMut.isPending ? 'Збереження…' : 'Зберегти'}
            </button>
          </div>
        </div>
      )}

      {dayObjects.length > 0 && (
        <div className="m-group">
          {dayObjects.map((p) => (
            <Link key={p.id} to={`/projects/${p.id}`} className="m-row no-underline">
              <span className="flex-1 min-w-0">
                <b className="block truncate text-[15px] font-medium">{p.name}</b>
                <span className="cpc-muted text-[12px]">
                  Об’єкт · {statusLabel(p.status)}
                  {p.start_date ? ` · ${formatDateUk(p.start_date)}${p.end_date ? ` → ${formatDateUk(p.end_date)}` : ''}` : ''}
                </span>
              </span>
              <ChevronRight size={16} />
            </Link>
          ))}
        </div>
      )}

      {eventsQ.isLoading && <p className="cpc-muted text-[14px]">Завантаження…</p>}
      {!eventsQ.isLoading && !notReady && dayEvents.length === 0 && dayObjects.length === 0 && (
        <p className="cpc-muted text-[14px]">На цей день нічого не заплановано.</p>
      )}

      {dayEvents.length > 0 && (
        <div className="m-group" aria-label="Події дня">
          {dayEvents.map((ev: CalendarEvent) => {
            const obj = ev.project_id ? projectById.get(ev.project_id) : undefined;
            return (
              <div key={ev.id} className="m-row" data-event-id={ev.id}>
                <button
                  type="button"
                  onClick={() => doneMut.mutate({ id: ev.id, done: !ev.done })}
                  className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center cursor-pointer"
                  style={{
                    border: `2px solid ${ev.done ? 'var(--m-success)' : 'var(--m-line)'}`,
                    background: ev.done ? 'var(--m-success)' : 'transparent',
                    color: 'var(--m-on-accent)',
                  }}
                  aria-label={ev.done ? 'Позначити як невиконане' : 'Позначити як виконане'}
                  aria-pressed={ev.done}
                >
                  {ev.done && <Check size={14} />}
                </button>
                <span className="flex-1 min-w-0">
                  <b
                    className="block truncate text-[15px] font-medium"
                    style={{ textDecoration: ev.done ? 'line-through' : 'none' }}
                  >
                    {ev.title}
                  </b>
                  <span className="cpc-muted text-[12px]">
                    {ev.start_time ? `${hhmm(ev.start_time)}${ev.end_time ? `–${hhmm(ev.end_time)}` : ''} · ` : ''}
                    {EVENT_KIND_LABEL[ev.kind] ?? ev.kind}
                    {obj ? ` · ${obj.name}` : ''}
                  </span>
                  {ev.notes && <span className="block cpc-muted text-[12px] truncate">{ev.notes}</span>}
                </span>
                <button
                  type="button"
                  className="w-10 h-10 flex items-center justify-center rounded-lg border-0 cursor-pointer"
                  style={{ background: 'transparent', color: 'var(--m-muted)' }}
                  aria-label={`Редагувати «${ev.title}»`}
                  onClick={() => {
                    setFormError(null);
                    setDraft({
                      id: ev.id,
                      title: ev.title,
                      kind: ev.kind,
                      event_date: ev.event_date,
                      start_time: hhmm(ev.start_time),
                      end_time: hhmm(ev.end_time),
                      project_id: ev.project_id,
                      notes: ev.notes ?? '',
                    });
                  }}
                >
                  <Pencil size={16} />
                </button>
                <button
                  type="button"
                  className="w-10 h-10 flex items-center justify-center rounded-lg border-0 cursor-pointer"
                  style={{ background: 'transparent', color: 'var(--m-danger)' }}
                  aria-label={`Видалити «${ev.title}»`}
                  onClick={() => {
                    if (window.confirm(`Перемістити «${ev.title}» у кошик?`)) trashMut.mutate(ev.id);
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {projects.some((p) => isActiveStatus(p.status) && !p.start_date) && (
        <p className="cpc-muted text-[12px]">
          Щоб об’єкт з’явився в календарі, вкажіть дати початку і завершення в його картці.
        </p>
      )}
    </div>
  );
}
