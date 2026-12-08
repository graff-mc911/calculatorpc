import { activeTabFor, NAV_TABS, showQuickBar } from '../src/app/navTabs.ts';

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  if (got === want) console.log(`OK: ${msg}`);
  else {
    console.error(`FAIL: ${msg} — got ${String(got)}, want ${String(want)}`);
    failed += 1;
  }
};

eq(NAV_TABS.length, 5, 'exactly five main tabs');
eq(NAV_TABS.map((t) => t.id).join(','), 'home,projects,calculator,finance,profile', 'tab order');
eq(activeTabFor('/'), 'home', '/ → home');
eq(activeTabFor('/projects'), 'projects', '/projects');
eq(activeTabFor('/projects/abc'), 'projects', '/projects/:id');
eq(activeTabFor('/clients/1/edit'), 'projects', 'clients live under objects');
eq(activeTabFor('/calendar'), 'projects', 'calendar lives under objects');
eq(activeTabFor('/calculator'), 'calculator', '/calculator');
eq(activeTabFor('/prices'), 'calculator', 'prices under calculator');
eq(activeTabFor('/invoices/new'), 'finance', 'invoices under finance');
eq(activeTabFor('/scan'), 'finance', 'scan under finance');
eq(activeTabFor('/receipt/5'), 'finance', 'receipt under finance');
eq(activeTabFor('/receiptsX'), null, 'no false prefix match');
eq(activeTabFor('/settings'), 'profile', 'settings under profile');
eq(activeTabFor('/paywall'), 'profile', 'paywall under profile');
eq(showQuickBar('/projects/abc'), true, 'quick bar inside object');
eq(showQuickBar('/projects'), false, 'no quick bar on list');
eq(showQuickBar('/'), false, 'no quick bar on home');

if (failed) {
  console.error(`\n${failed} nav check(s) failed`);
  process.exit(1);
}
console.log('\nAll nav checks passed');
