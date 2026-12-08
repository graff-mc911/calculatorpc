import { UI_ROWS, UI_DICT } from '../src/i18n/ui.ts';
import { DOC_ROWS_FOR_TEST, docT, docUnit, docCategory } from '../src/i18n/docs.ts';
import { UI_LANGS, detectLanguage, docLang, intlLocale, LANG_META } from '../src/i18n/locales.ts';
import { reportTables } from '../src/core/finance/report.ts';
import { actLines } from '../src/core/projects/act.ts';
import { formatCents } from '../src/core/money.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

ok(UI_LANGS.join(',') === 'uk,en,es,de,pl,fr,it,pt', 'exactly the 8 languages of the spec');
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
for (const [name, rows] of [['ui', UI_ROWS], ['docs', DOC_ROWS_FOR_TEST]] as const) {
  let bad = 0;
  for (const [key, row] of Object.entries(rows as Record<string, readonly string[]>)) {
    if (row.length !== 8 || row.some((x) => !x || !x.trim())) { bad++; console.error(`  ${name}.${key}: missing translation`); continue; }
    if (new Set(row.map(vars)).size !== 1) { bad++; console.error(`  ${name}.${key}: placeholders differ`); }
    // a non-Ukrainian column must not contain Cyrillic (copy-paste slip)
    row.slice(1).forEach((x, i) => { if (/[А-Яа-яІіЇїЄєҐґ]/.test(x)) { bad++; console.error(`  ${name}.${key}[${UI_LANGS[i + 1]}]: Cyrillic`); } });
  }
  ok(bad === 0, `${name}: ${Object.keys(rows).length} keys × 8 languages complete, placeholders consistent`);
}
ok(UI_LANGS.every((l) => Object.keys(UI_DICT[l]).length === Object.keys(UI_ROWS).length), 'dictionaries built for every language');

// detection
ok(detectLanguage(['pl-PL', 'en-US']) === 'pl', 'pl-PL → Polish');
ok(detectLanguage(['pt-BR']) === 'pt' && detectLanguage(['de-AT']) === 'de' && detectLanguage(['es-MX']) === 'es', 'regional variants → base language');
ok(detectLanguage(['ru-RU', 'uk-UA']) === 'uk', 'first supported in the list wins');
ok(detectLanguage(['ru-RU']) === 'en' && detectLanguage(['ja']) === 'en' && detectLanguage([]) === 'en', 'unsupported → English');
ok(docLang('ru') === 'en' && docLang('de') === 'de', 'documents: unsupported language → English');
ok(intlLocale('pl') === 'pl-PL' && intlLocale('xx') === 'en-GB', 'Intl locale per language');
ok(LANG_META.pl.currency === 'PLN' && LANG_META.uk.currency === 'UAH' && LANG_META.de.currency === 'EUR', 'regional default currency');

// regional formats
ok(formatCents(123456, 'EUR', intlLocale('de')).replace(/\s/g, ' ') === '1.234,56 €', 'de money format');
ok(formatCents(123456, 'EUR', intlLocale('en')) === '€1,234.56', 'en money format');
ok(/1\s234,56\s€/.test(formatCents(123456, 'EUR', intlLocale('fr'))), 'fr money format');
ok(/1\s?234,56\szł/.test(formatCents(123456, 'PLN', intlLocale('pl'))), 'pl złoty format');

// documents in the chosen language
ok(docT('de')('actTitle', { no: 'A-1' }) === 'Abnahmeprotokoll Nr. A-1', 'act title in German');
ok(docT('es')('actStatement', { total: '10 €' }).includes('10 €'), 'statement keeps the amount');
ok(docT('uk')('actTitle', { no: 'A-1' }) === 'Акт виконаних робіт № A-1', 'Ukrainian unchanged');
ok(docUnit('m2', 'de') === 'm²' && docUnit('pcs', 'de') === 'Stk.' && docUnit('pcs', 'uk') === 'шт' && docUnit('custom', 'pl') === 'custom', 'units per language');
ok(docCategory('materials', 'it') === 'Materiali' && docCategory('unknown', 'fr') === 'Autre', 'expense categories per language');
const { lines } = actLines([{ title: 'Fliesen', quantity: 2, unit: 'm2', unit_price: 10 }, { title: 'Silikon', quantity: 1, unit: 'pcs', unit_price: 5 }], 'de');
ok(lines[1].unit === 'Stk.', 'act lines use document language units');
const s = { incomeCents: 10000, expenseCents: 2500, netCents: 7500, vatOutCents: 0, vatInCents: 0, vatBalanceCents: -100, byCategory: [{ category: 'tools', cents: 2500 }] } as never;
const rt = reportTables(
  [{ id: '1', kind: 'expense', source: 'receipt', date: '2026-12-02', cents: 2500, vatCents: 0, label: 'OBI', category: 'tools', projectId: null } as never],
  { from: '2026-12-01', to: '2026-12-31' }, s, (c) => docCategory(c, 'pl'), 'pl',
);
ok(rt.summary[0][0] === 'Otrzymano' && rt.summary[5][0] === 'VAT do zwrotu', 'report summary in Polish');
ok(rt.rows[0].kind === 'Wydatek' && rt.rows[0].source === 'Paragon' && rt.rows[0].category === 'Narzędzia', 'report rows in Polish');
const rtUk = reportTables([], { from: '2026-12-01', to: '2026-12-31' }, s, (c) => docCategory(c, 'uk'));
ok(rtUk.summary[0][0] === 'Отримано', 'report default stays Ukrainian');

console.log(`verify-i18n: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
