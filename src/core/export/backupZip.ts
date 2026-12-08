import { strToU8, zipSync, type Zippable } from 'fflate';
import { autoColumns, safeFileName, toCsv } from './csv';

export type Row = Record<string, unknown>;

export type BackupInput = {
  exportedAt: string;
  userEmail?: string | null;
  tables: Record<string, Row[]>;
  /** Tables that could not be read (not created yet, or an error). */
  missing: Array<{ table: string; reason: string }>;
  files: Array<{ path: string; data: Uint8Array }>;
  skippedFiles: Array<{ name: string; reason: string }>;
};

/** Tables that also get a CSV copy for spreadsheets. */
export const CSV_TABLES = [
  'projects',
  'project_work_items',
  'project_expenses',
  'project_prepayments',
  'clients',
  'invoices',
  'receipts',
  'calendar_events',
];

const README = (input: BackupInput) =>
  [
    'MAISTRO — резервна копія ваших даних',
    `Створено: ${input.exportedAt}`,
    '',
    'data/*.json — повні дані кожної таблиці (для відновлення або перенесення).',
    'csv/*.csv — ті самі дані для Excel / Google Таблиць (роздільник «;», UTF-8).',
    'files/ — ваші фото й документи (якщо ви обрали «з файлами»).',
    'manifest.json — перелік таблиць, кількість рядків і що не вдалося експортувати.',
    '',
    'Файл містить особисті дані ваших клієнтів. Зберігайте його в надійному місці.',
    '',
  ].join('\r\n');

export function buildManifest(input: BackupInput) {
  return {
    format: 'maistro-backup',
    version: 1,
    exported_at: input.exportedAt,
    account: input.userEmail ?? null,
    tables: Object.fromEntries(Object.entries(input.tables).map(([t, rows]) => [t, rows.length])),
    missing_tables: input.missing,
    files: input.files.length,
    skipped_files: input.skippedFiles,
  };
}

export function buildBackupZip(input: BackupInput): Uint8Array {
  const entries: Zippable = {
    'README.txt': strToU8(README(input)),
    'manifest.json': strToU8(JSON.stringify(buildManifest(input), null, 2)),
  };
  for (const [table, rows] of Object.entries(input.tables)) {
    entries[`data/${table}.json`] = strToU8(JSON.stringify(rows, null, 2));
    if (CSV_TABLES.includes(table) && rows.length > 0) {
      entries[`csv/${table}.csv`] = strToU8(toCsv(rows, autoColumns(rows)));
    }
  }
  const used = new Set<string>();
  for (const f of input.files) {
    const parts = f.path.split('/').map((p) => safeFileName(p));
    const full = `files/${parts.join('/')}`;
    const dot = full.lastIndexOf('.');
    const stem = dot > full.lastIndexOf('/') ? full.slice(0, dot) : full;
    const ext = dot > full.lastIndexOf('/') ? full.slice(dot) : '';
    let name = full;
    for (let i = 2; used.has(name); i += 1) name = `${stem} (${i})${ext}`;
    used.add(name);
    // images/PDFs are already compressed: store without re-compressing
    entries[name] = [f.data, { level: 0 }];
  }
  return zipSync(entries, { level: 6 });
}
