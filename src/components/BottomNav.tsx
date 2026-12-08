import React, { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { activeTabFor, NAV_TABS, showQuickBar } from '../app/navTabs';
import { QuickActionsBar } from './QuickActionsBar';
import { useQuickActionsContext } from './QuickActionsContext';

/**
 * Mobile bottom nav — MAISTRO five sections. Quick-add strip only inside an object.
 */
export const BottomNav: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { t } = useLanguage();
  const qa = useQuickActionsContext();
  const activeId = activeTabFor(pathname);
  const quick = showQuickBar(pathname);

  useEffect(() => {
    document.documentElement.dataset.quickbar = quick ? '1' : '0';
  }, [quick]);

  return (
    <nav
      className="no-print fixed bottom-0 inset-x-0 z-40 lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      aria-label="Main"
    >
      <div
        className="cpc-shell"
        style={{ background: 'var(--m-bg)', borderTop: '1px solid var(--m-line)' }}
      >
        {quick ? (
          <div className="px-3 pt-2">
            <QuickActionsBar handlers={qa?.handlers} />
          </div>
        ) : null}

        <div className="flex items-stretch px-0.5 pt-1.5 pb-1">
          {NAV_TABS.map((tab) => {
            const active = tab.id === activeId;
            const translated = t(tab.labelKey);
            const label = translated === tab.labelKey ? tab.label : translated;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.path)}
                className="flex-1 flex flex-col items-center justify-end gap-0.5 min-h-[56px] pb-1 bg-transparent border-0 cursor-pointer"
                style={{
                  color: active ? 'var(--m-accent)' : 'var(--m-muted)',
                  fontSize: 11,
                  fontWeight: active ? 600 : 500,
                  lineHeight: 1.15,
                }}
                aria-current={active ? 'page' : undefined}
              >
                <tab.Icon size={22} strokeWidth={active ? 2.25 : 1.75} />
                <span className="truncate max-w-full px-0.5">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
};
