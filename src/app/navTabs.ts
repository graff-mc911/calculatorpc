import { Building2, Calculator, Home, User, Wallet, type LucideIcon } from 'lucide-react';

export type NavTabId = 'home' | 'projects' | 'calculator' | 'finance' | 'profile';

export type NavTab = {
  id: NavTabId;
  path: string;
  /** Fallback label (uk) when no translation key exists. */
  label: string;
  /** i18n key in languages.ts */
  labelKey: string;
  Icon: LucideIcon;
};

/** MAISTRO main menu (ТЗ етап 3): exactly five sections. */
export const NAV_TABS: NavTab[] = [
  { id: 'home', path: '/', label: 'Головна', labelKey: 'navHome', Icon: Home },
  { id: 'projects', path: '/projects', label: 'Об’єкти', labelKey: 'navObjects', Icon: Building2 },
  { id: 'calculator', path: '/calculator', label: 'Розрахунок', labelKey: 'navCalculator', Icon: Calculator },
  { id: 'finance', path: '/finance', label: 'Фінанси', labelKey: 'navFinance', Icon: Wallet },
  { id: 'profile', path: '/profile', label: 'Профіль', labelKey: 'navProfile', Icon: User },
];

const SECTION_PREFIXES: Array<[NavTabId, string[]]> = [
  // Clients and calendar live inside Objects.
  ['projects', ['/projects', '/clients', '/calendar']],
  ['calculator', ['/calculator', '/prices']],
  ['finance', ['/finance', '/invoices', '/payments', '/expenses', '/receipts', '/receipt', '/scan']],
  [
    'profile',
    ['/profile', '/account', '/settings', '/language', '/paywall', '/contact', '/chat', '/owner', '/pdf-creator'],
  ],
];

/** Which main tab a route belongs to. */
export function activeTabFor(pathname: string): NavTabId | null {
  if (pathname === '/') return 'home';
  for (const [id, prefixes] of SECTION_PREFIXES) {
    if (prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return id;
  }
  return null;
}

/** Quick-add strip (work / expense / advance) is only useful inside an object. */
export function showQuickBar(pathname: string): boolean {
  return /^\/projects\/[^/]+/.test(pathname);
}
