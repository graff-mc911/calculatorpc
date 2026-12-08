import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, RotateCcw, Trash2 } from 'lucide-react';
import { useToastContext } from '../../contexts/ToastContext';
import {
  ACTION_LABEL,
  ENTITY_LABEL,
  TRASH_KIND_LABEL,
  collectBackup,
  listActivity,
  listTrash,
  purgeItem,
  restoreItem,
  type TrashItem,
} from '../../lib/archiveApi';
import { buildBackupZip } from '../../core/export/backupZip';

type Tab = 'trash' | 'history' | 'backup';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'trash', label: 'Кошик' },
  { id: 'history', label: 'Історія' },
  { id: 'backup', label: 'Копія' },
];

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Private archive: trash with restore / permanent delete, activity history, full ZIP backup. */
export default function ArchivePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'trash') as Tab;

  return (
    <div className="cpc-page flex flex-col gap-3 pb-6">
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="w-11 h-11 flex items-center justify-center rounded-xl border-0 cursor-pointer"
          style={{ background: 'var(--m-card)', color: 'var(--m-text)' }}
          aria-label="Назад до профілю"
        >
          <ArrowLeft size={18} />
        </button>
        <h1 className="text-[22px] font-bold" style={{ color: 'var(--m-text)' }}>
          Архів
        </h1>
      </div>
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl" style={{ background: 'var(--m-card)' }} role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams({ tab: t.id }, { replace: true })}
            className="min-h-[40px] rounded-lg text-[14px] font-semibold border-0 cursor-pointer"
            style={
              tab === t.id
                ? { background: 'var(--m-accent)', color: 'var(--m-on-accent)' }
                : { background: 'transparent', color: 'var(--m-muted)' }
            }
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'trash' && <TrashTab />}
      {tab === 'history' && <HistoryTab />}
      {tab === 'backup' && <BackupTab />}
    </div>
  );
}

function TrashTab() {
  const qc = useQueryClient();
  const { showSuccess, showError } = useToastContext();
  const q = useQuery({ queryKey: ['trash'], queryFn: listTrash });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['trash'] });
    qc.invalidateQueries({ queryKey: ['projects'] });
    qc.invalidateQueries({ queryKey: ['clients'] });
    qc.invalidateQueries({ queryKey: ['calendar-events'] });
  };
  const restore = useMutation({
    mutationFn: (it: TrashItem) => restoreItem(it),
    onSuccess: (_r, it) => {
      showSuccess(`Відновлено: ${it.label}`);
      refresh();
    },
    onError: () => showError('Не вдалося відновити'),
  });
  const purge = useMutation({
    mutationFn: (it: TrashItem) => purgeItem(it),
    onSuccess: (_r, it) => {
      showSuccess(`Видалено назавжди: ${it.label}`);
      refresh();
    },
    onError: () => showError('Не вдалося видалити'),
  });

  if (q.isLoading) return <p className="cpc-muted text-[14px]">Завантаження…</p>;
  if (q.error) return <div className="m-alert" role="alert">Не вдалося завантажити кошик</div>;
  const { items, unavailable } = q.data!;
  return (
    <>
      <p className="cpc-muted text-[13px]">
        Видалені об’єкти, клієнти, події та файли зберігаються тут, доки ви не видалите їх назавжди.
      </p>
      {unavailable.length > 0 && (
        <p className="cpc-muted text-[12px]">
          Ще без кошика (потрібне оновлення бази): {unavailable.map((k) => TRASH_KIND_LABEL[k]).join(', ')}.
        </p>
      )}
      {items.length === 0 ? (
        <p className="cpc-muted text-[14px]">Кошик порожній.</p>
      ) : (
        <div className="m-group" aria-label="Кошик">
          {items.map((it) => (
            <div key={`${it.kind}-${it.id}`} className="m-row">
              <span className="flex-1 min-w-0">
                <b className="block truncate text-[15px] font-medium">{it.label}</b>
                <span className="cpc-muted text-[12px]">
                  {TRASH_KIND_LABEL[it.kind]} · видалено {fmt(it.deleted_at)}
                </span>
              </span>
              <button
                type="button"
                className="w-10 h-10 flex items-center justify-center rounded-lg border-0 cursor-pointer"
                style={{ background: 'transparent', color: 'var(--m-success)' }}
                aria-label={`Відновити «${it.label}»`}
                disabled={restore.isPending}
                onClick={() => restore.mutate(it)}
              >
                <RotateCcw size={17} />
              </button>
              <button
                type="button"
                className="w-10 h-10 flex items-center justify-center rounded-lg border-0 cursor-pointer"
                style={{ background: 'transparent', color: 'var(--m-danger)' }}
                aria-label={`Видалити назавжди «${it.label}»`}
                disabled={purge.isPending}
                onClick={() => {
                  if (window.confirm(`Видалити «${it.label}» назавжди? Це не можна скасувати.`)) purge.mutate(it);
                }}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function HistoryTab() {
  const q = useInfiniteQuery({
    queryKey: ['activity'],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => listActivity(pageParam),
    getNextPageParam: (last) => (last && last.length === 50 ? last[last.length - 1].id : undefined),
  });
  if (q.isLoading) return <p className="cpc-muted text-[14px]">Завантаження…</p>;
  if (q.error) return <div className="m-alert" role="alert">Не вдалося завантажити історію</div>;
  if (q.data?.pages[0] === null) {
    return <p className="cpc-muted text-[14px]">Історія дій з’явиться після оновлення бази.</p>;
  }
  const rows = (q.data?.pages ?? []).flatMap((p) => p ?? []);
  if (rows.length === 0) return <p className="cpc-muted text-[14px]">Поки що немає дій.</p>;
  return (
    <>
      <div className="m-group" aria-label="Історія дій">
        {rows.map((r) => (
          <div key={r.id} className="m-row">
            <span className="flex-1 min-w-0">
              <b className="block truncate text-[15px] font-medium">
                {ENTITY_LABEL[r.entity] ?? r.entity}
                {r.label ? ` «${r.label}»` : ''}
              </b>
              <span className="cpc-muted text-[12px]">
                {ACTION_LABEL[r.action] ?? r.action} · {fmt(r.at)}
              </span>
            </span>
          </div>
        ))}
      </div>
      {q.hasNextPage && (
        <button type="button" className="m-btn" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
          Показати ще
        </button>
      )}
    </>
  );
}

function BackupTab() {
  const { showSuccess, showError } = useToastContext();
  const [withFiles, setWithFiles] = useState(true);
  const [progress, setProgress] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);

  const run = async () => {
    setSummary(null);
    setProgress('Підготовка…');
    try {
      const input = await collectBackup({ includeFiles: withFiles, onProgress: setProgress });
      setProgress('Пакування ZIP…');
      const zip = buildBackupZip(input);
      const day = input.exportedAt.slice(0, 10);
      downloadBlob(new Blob([zip as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `maistro-backup-${day}.zip`);
      const rows = Object.values(input.tables).reduce((n, t) => n + t.length, 0);
      setSummary(
        `Таблиць: ${Object.keys(input.tables).length}, записів: ${rows}, файлів: ${input.files.length}` +
          (input.skippedFiles.length ? `, пропущено файлів: ${input.skippedFiles.length}` : '') +
          (input.missing.length ? `. Без даних: ${input.missing.map((m) => m.table).join(', ')}` : '')
      );
      showSuccess('Резервну копію завантажено');
    } catch {
      showError('Не вдалося створити копію');
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="cpc-card flex flex-col gap-3">
      <p className="text-[14px]" style={{ color: 'var(--m-text)' }}>
        Повна копія ваших даних одним ZIP-файлом: таблиці у форматі JSON і CSV (для Excel), а також фото й
        документи. Файл створюється у вашому браузері і нікуди не надсилається.
      </p>
      <label className="flex items-center gap-2 text-[14px]" style={{ color: 'var(--m-text)' }}>
        <input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />
        Додати фото й документи (до 200 МБ)
      </label>
      <button type="button" className="m-btn m-btn--accent" disabled={!!progress} onClick={run}>
        <Download size={18} /> {progress ?? 'Завантажити резервну копію'}
      </button>
      {summary && (
        <p className="text-[13px]" style={{ color: 'var(--m-success)' }} role="status">
          {summary}
        </p>
      )}
    </div>
  );
}
