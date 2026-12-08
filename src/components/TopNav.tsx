import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Globe, LogOut, User } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { supabase } from '../lib/supabase';
import { languages } from '../lib/languages';
import { motion, AnimatePresence } from 'framer-motion';
import { QuickActionsBar } from './QuickActionsBar';
import { useQuickActionsContext } from './QuickActionsContext';
import { MaistroLogo } from './MaistroLogo';
import { activeTabFor, NAV_TABS, showQuickBar } from '../app/navTabs';

/**
 * Desktop header — primary nav + quick actions for monitor layouts.
 */
export const TopNav: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { language, setLanguage, t } = useLanguage();
  const [showLanguageMenu, setShowLanguageMenu] = useState(false);
  const qa = useQuickActionsContext();

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate('/login');
  };

  const currentLanguage = languages.find((lang) => lang.code === language) || languages[0];

  const activeId = activeTabFor(pathname);
  const quick = showQuickBar(pathname);

  return (
    <nav
      className="no-print hidden lg:block fixed top-0 left-0 right-0 z-50"
      style={{
        background: 'var(--cpc-bg)',
        borderBottom: '1px solid var(--cpc-line)',
      }}
      aria-label="Desktop"
    >
      <div className="cpc-shell px-4 xl:px-6">
        <div className="flex items-center justify-between h-14 gap-3">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 p-0 m-0 bg-transparent border-0 cursor-pointer shrink-0"
            aria-label="Home"
          >
            <MaistroLogo size={30} />
          </button>

          <div className="flex items-center gap-1 flex-1 justify-center min-w-0 px-2">
            {NAV_TABS.map((tab) => {
              const active = tab.id === activeId;
              const translated = t(tab.labelKey);
              const label = translated === tab.labelKey ? tab.label : translated;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigate(tab.path)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg text-[13px] font-medium border-0 cursor-pointer transition-colors"
                  style={{
                    color: active ? 'var(--cpc-copper-light)' : 'var(--cpc-muted)',
                    background: active ? 'rgba(233,154,68,0.14)' : 'transparent',
                  }}
                  aria-current={active ? 'page' : undefined}
                >
                  <tab.Icon size={16} strokeWidth={active ? 2.25 : 1.75} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowLanguageMenu(!showLanguageMenu)}
                className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium rounded-lg transition-all border-0 bg-transparent cursor-pointer"
                style={{ color: 'var(--cpc-muted)' }}
              >
                <Globe className="h-4 w-4" />
                <span>{currentLanguage.flag}</span>
              </button>
              <AnimatePresence>
                {showLanguageMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="absolute right-0 top-full mt-2 w-80 rounded-xl shadow-lg overflow-hidden p-2 z-50"
                    style={{
                      background: 'var(--cpc-card)',
                      border: '1px solid var(--cpc-line)',
                    }}
                  >
                    <div className="grid grid-cols-2 gap-1">
                      {languages.map((lang) => (
                        <button
                          key={lang.code}
                          type="button"
                          onClick={() => {
                            setLanguage(lang.code);
                            setShowLanguageMenu(false);
                          }}
                          className="text-left px-3 py-2 text-sm rounded-lg transition-all flex items-center gap-2 border-0 cursor-pointer"
                          style={{
                            color:
                              language === lang.code
                                ? 'var(--cpc-copper-light)'
                                : 'var(--cpc-muted)',
                            background:
                              language === lang.code
                                ? 'rgba(233,154,68,0.14)'
                                : 'transparent',
                          }}
                        >
                          <span>{lang.flag}</span>
                          <span className="truncate">{lang.name}</span>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="p-2 rounded-lg transition-all border-0 bg-transparent cursor-pointer"
              style={{ color: 'var(--cpc-muted)' }}
              aria-label="Profile"
            >
              <User className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="p-2 rounded-lg transition-all hover:text-red-400 border-0 bg-transparent cursor-pointer"
              style={{ color: 'var(--cpc-muted)' }}
              aria-label="Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {quick ? (
          <div className="pb-2.5">
            <QuickActionsBar handlers={qa?.handlers} />
          </div>
        ) : null}
      </div>
    </nav>
  );
};
