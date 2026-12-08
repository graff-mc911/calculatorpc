import {
  OBJECT_STATUSES,
  isActiveStatus,
  legacyStatusFor,
  matchesFilter,
  normalizeStatus,
  statusLabel,
} from '../src/core/projects/status.ts';
import {
  addDays,
  addMonths,
  groupByDate,
  inSpan,
  isIsoDate,
  monthGrid,
  formatDateUk,
} from '../src/core/calendar/month.ts';
import { validateEvent } from '../src/core/calendar/events.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

// statuses
ok(OBJECT_STATUSES.length === 8, '8 statuses');
ok(normalizeStatus('draft') === 'new', 'legacy draft → new');
ok(normalizeStatus('garbage') === 'new' && normalizeStatus(null) === 'new', 'unknown → new');
ok(statusLabel('awaiting_approval') === 'Очікує погодження', 'uk label');
ok(isActiveStatus('paused') && isActiveStatus('draft') && !isActiveStatus('paid'), 'active set');
ok(matchesFilter('in_progress', 'all') && !matchesFilter('archived', 'all'), '"all" hides archive');
ok(matchesFilter('archived', 'archived') && !matchesFilter('paid', 'archived'), 'archive filter');
ok(matchesFilter('planned', 'active') && !matchesFilter('completed', 'active'), 'active filter');
ok(legacyStatusFor('new') === 'draft' && legacyStatusFor('paid') === 'paid', 'legacy fallback');
ok(legacyStatusFor('paused') === null, 'no legacy value for paused');
const counts = { all: 0, active: 0, completed: 0, paid: 0, archived: 0 };
for (const s of OBJECT_STATUSES) for (const k of Object.keys(counts) as (keyof typeof counts)[]) if (matchesFilter(s, k)) counts[k]++;
ok(counts.all === 7 && counts.active === 5 && counts.archived === 1, 'filter groups partition statuses');

// calendar math
const dec = monthGrid(2026, 11); // December 2026 starts on Tuesday
ok(dec.length === 6 && dec.every((w) => w.length === 7), '6×7 grid');
ok(dec[0][0].date === '2026-11-30' && !dec[0][0].inMonth, 'week starts Monday (30 Nov)');
ok(dec[0][1].date === '2026-12-01' && dec[0][1].inMonth, '1 Dec on Tuesday');
const feb = monthGrid(2027, 1);
ok(feb.flat().filter((d) => d.inMonth).length === 28, 'Feb 2027 has 28 days');
const leap = monthGrid(2028, 1);
ok(leap.flat().filter((d) => d.inMonth).length === 29, 'Feb 2028 has 29 days');
ok(addDays('2026-12-31', 1) === '2027-01-01', 'addDays across year');
ok(addDays('2027-03-28', 1) === '2027-03-29', 'addDays across DST change');
const jan = addMonths(2026, 11, 1);
ok(jan.year === 2027 && jan.month0 === 0, 'addMonths forward across year');
const nov = addMonths(2027, 0, -2);
ok(nov.year === 2026 && nov.month0 === 10, 'addMonths backward across year');
ok(isIsoDate('2026-02-28') && !isIsoDate('2026-02-30') && !isIsoDate('26-1-1'), 'isIsoDate');
ok(inSpan('2026-12-05', '2026-12-01', '2026-12-10') && !inSpan('2026-12-11', '2026-12-01', '2026-12-10'), 'inSpan range');
ok(inSpan('2026-12-01', '2026-12-01', null) && !inSpan('2026-12-02', '2026-12-01', null), 'inSpan single day');
ok(!inSpan('2026-12-01', null, '2026-12-10'), 'no start → no span');
const g = groupByDate([{ event_date: '2026-12-01' }, { event_date: '2026-12-01' }, { event_date: '2026-12-02' }]);
ok(g.get('2026-12-01')?.length === 2 && g.get('2026-12-02')?.length === 1, 'groupByDate');

ok(formatDateUk('2026-12-05') === '05.12.2026', 'formatDateUk');

// event validation
const base = { title: 'Замір', kind: 'visit' as const, event_date: '2026-12-12' };
ok(validateEvent(base) === null, 'valid event');
ok(validateEvent({ ...base, title: '  ' }) !== null, 'empty title rejected');
ok(validateEvent({ ...base, event_date: '' }) !== null, 'missing date rejected');
ok(validateEvent({ ...base, start_time: '10:00', end_time: '09:00' }) !== null, 'end before start rejected');
ok(validateEvent({ ...base, title: 'x'.repeat(201) }) !== null, 'long title rejected');

if (failed) { console.error(`\n${failed} failed, ${passed} passed`); process.exit(1); }
console.log(`\nAll objects/calendar checks passed (${passed})`);
