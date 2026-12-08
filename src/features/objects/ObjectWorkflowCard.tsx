import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, ChevronDown, ChevronUp, History } from 'lucide-react';
import { useToastContext } from '../../contexts/ToastContext';
import { CpcStatusBadge } from '../../components/cpc/CpcStatusBadge';
import {
  OBJECT_STATUSES,
  STATUS_LABEL_UK,
  normalizeStatus,
  statusLabel,
  statusTone,
  type ObjectStatus,
} from '../../core/projects/status';
import { formatDateUk, toIsoDate } from '../../core/calendar/month';
import {
  ProjectsSchemaMissingError,
  StatusNeedsMigrationError,
  listStatusHistory,
  updateProject,
  updateProjectStatus,
  type Project,
} from '../../lib/projectsApi';
import { EVENT_KIND_LABEL, listProjectEvents } from '../../lib/calendarApi';

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Status (8 steps), work dates, status history and upcoming calendar events of one object. */
export function ObjectWorkflowCard({ project }: { project: Project }) {
  const qc = useQueryClient();
  const { showSuccess, showError } = useToastContext();
  const current = normalizeStatus(project.status);
  const [picking, setPicking] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [start, setStart] = useState(project.start_date ?? '');
  const [end, setEnd] = useState(project.end_date ?? '');
  const datesSupported = project.start_date !== undefined;

  useEffect(() => {
    setStart(project.start_date ?? '');
    setEnd(project.end_date ?? '');
  }, [project.start_date, project.end_date]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['project-bundle', project.id] });
    qc.invalidateQueries({ queryKey: ['projects'] });
    qc.invalidateQueries({ queryKey: ['project-status-history', project.id] });
  };

  const historyQ = useQuery({
    queryKey: ['project-status-history', project.id],
    queryFn: () => listStatusHistory(project.id),
    enabled: showHistory,
  });
  const today = toIsoDate(new Date());
  const eventsQ = useQuery({
    queryKey: ['calendar-events', 'project', project.id],
    queryFn: () => listProjectEvents(project.id),
  });
  const upcoming = (eventsQ.data ?? []).filter((e) => e.event_date >= today && !e.done).slice(0, 3);

  const statusMut = useMutation({
    mutationFn: (s: ObjectStatus) => updateProjectStatus(project.id, s),
    onSuccess: (p, s) => {
      setPicking(false);
      if (normalizeStatus(p.status) !== s) {
        showError(`Збережено як «${statusLabel(p.status)}»: база ще не оновлена до 8 статусів`);
      } else {
        showSuccess(`Статус: ${STATUS_LABEL_UK[s]}`);
      }
      refresh();
    },
    onError: (e) =>
      showError(
        e instanceof StatusNeedsMigrationError
          ? 'Цей статус стане доступним після оновлення бази'
          : 'Не вдалося змінити статус'
      ),
  });

  const datesMut = useMutation({
    mutationFn: () => {
      if (start && end && end < start) throw new Error('DATES');
      return updateProject(project.id, { start_date: start || null, end_date: end || null });
    },
    onSuccess: () => {
      showSuccess('Терміни збережено');
      refresh();
    },
    onError: (e) =>
      showError(
        (e as Error).message === 'DATES'
          ? 'Дата завершення не може бути раніше початку'
          : e instanceof ProjectsSchemaMissingError
            ? 'Терміни стануть доступні після оновлення бази'
            : 'Не вдалося зберегти терміни'
      ),
  });

  const datesDirty = (project.start_date ?? '') !== start || (project.end_date ?? '') !== end;

  return (
    <div className="cpc-card mb-3 flex flex-col gap-3" aria-label="Статус і терміни">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <small className="cpc-card-label">Статус</small>
          <CpcStatusBadge label={statusLabel(project.status)} tone={statusTone(project.status)} />
        </div>
        <button
          type="button"
          className="m-btn !w-auto !min-h-[40px] !text-[13px] !px-3"
          onClick={() => setPicking((v) => !v)}
          aria-expanded={picking}
        >
          Змінити статус
        </button>
      </div>

      {picking && (
        <div className="grid grid-cols-2 gap-1.5" role="listbox" aria-label="Статус об’єкта">
          {OBJECT_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              role="option"
              aria-selected={s === current}
              disabled={statusMut.isPending}
              onClick={() => (s === current ? setPicking(false) : statusMut.mutate(s))}
              className="min-h-[44px] rounded-xl text-[14px] font-medium cursor-pointer"
              style={{
                background: s === current ? 'var(--m-accent)' : 'var(--m-bg)',
                color: s === current ? 'var(--m-on-accent)' : 'var(--m-text)',
                border: '1px solid var(--m-line)',
              }}
            >
              {STATUS_LABEL_UK[s]}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="m-label" htmlFor="obj-start">Початок робіт</label>
          <input
            id="obj-start"
            type="date"
            className="m-input !min-h-[44px]"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </div>
        <div>
          <label className="m-label" htmlFor="obj-end">Завершення</label>
          <input
            id="obj-end"
            type="date"
            className="m-input !min-h-[44px]"
            value={end}
            min={start || undefined}
            onChange={(e) => setEnd(e.target.value)}
          />
        </div>
      </div>
      {datesDirty && (
        <button
          type="button"
          className="m-btn m-btn--accent !min-h-[44px]"
          disabled={datesMut.isPending}
          onClick={() => datesMut.mutate()}
        >
          Зберегти терміни
        </button>
      )}
      {!datesSupported && (
        <p className="cpc-muted text-[12px]">Терміни й історія статусів з’являться після оновлення бази.</p>
      )}

      <div>
        <div className="flex items-center justify-between">
          <small className="cpc-card-label">Найближчі події</small>
          <Link
            to={`/calendar?project=${project.id}&date=${start && start > today ? start : today}`}
            className="flex items-center gap-1 text-[13px] font-medium no-underline"
            style={{ color: 'var(--m-accent)' }}
          >
            <CalendarPlus size={15} /> Додати подію
          </Link>
        </div>
        {upcoming.length === 0 ? (
          <p className="cpc-muted text-[13px] mt-1">Немає запланованих подій.</p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1">
            {upcoming.map((e) => (
              <li key={e.id} className="text-[13px]" style={{ color: 'var(--m-text)' }}>
                <Link to={`/calendar?date=${e.event_date}`} className="no-underline" style={{ color: 'inherit' }}>
                  {formatDateUk(e.event_date)}
                  {e.start_time ? ` ${e.start_time.slice(0, 5)}` : ''} · {e.title}
                  <span className="cpc-muted"> · {EVENT_KIND_LABEL[e.kind] ?? e.kind}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <button
        type="button"
        className="flex items-center gap-1.5 text-[13px] border-0 bg-transparent cursor-pointer p-0 self-start"
        style={{ color: 'var(--m-muted)' }}
        onClick={() => setShowHistory((v) => !v)}
        aria-expanded={showHistory}
      >
        <History size={14} /> Історія статусів {showHistory ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {showHistory && (
        <ul className="flex flex-col gap-1 text-[13px]" aria-label="Історія статусів">
          {historyQ.isLoading && <li className="cpc-muted">Завантаження…</li>}
          {historyQ.data?.length === 0 && <li className="cpc-muted">Змін статусу ще не було.</li>}
          {historyQ.data?.map((h) => (
            <li key={h.id} style={{ color: 'var(--m-text)' }}>
              <span className="cpc-muted">{fmtDateTime(h.changed_at)}</span> ·{' '}
              {h.from_status ? `${statusLabel(h.from_status)} → ` : ''}
              {statusLabel(h.to_status)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
