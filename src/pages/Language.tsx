import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, Smartphone } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { LANG_META, UI_LANGS } from '../i18n/locales';
import { languages } from '../lib/languages';

/** Interface + document language: the 8 MAISTRO languages, or follow the device. */
export const Language: React.FC = () => {
  const navigate = useNavigate();
  const { language, isAuto, setLanguage, t } = useLanguage();
  const legacy = !(UI_LANGS as readonly string[]).includes(language) ? languages.find((l) => l.code === language) : null;

  const row = (key: string, selected: boolean, onClick: () => void, icon: React.ReactNode, label: string) => (
    <button
      key={key}
      type="button"
      role="radio"
      aria-checked={selected}
      className="m-row"
      onClick={onClick}
      lang={key === 'auto' ? undefined : key}
    >
      {icon}
      <span className="flex-1 text-[15px]">{label}</span>
      {selected && <Check size={18} style={{ color: 'var(--m-accent)' }} />}
    </button>
  );

  return (
    <div className="cpc-page flex flex-col gap-3 pb-6">
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label={t('back')}
          className="w-11 h-11 flex items-center justify-center rounded-xl border-0 cursor-pointer"
          style={{ background: 'var(--m-card)', color: 'var(--m-text)' }}
        >
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-[22px] font-bold" style={{ color: 'var(--m-text)' }}>
          {t('language')}
        </h1>
      </div>

      <div className="m-group" role="radiogroup" aria-label={t('language')}>
        {row('auto', isAuto, () => setLanguage('auto'), <Smartphone size={20} style={{ color: 'var(--m-muted)' }} />, t('languageAuto'))}
        {UI_LANGS.map((code) =>
          row(code, !isAuto && language === code, () => setLanguage(code), <span className="text-[20px]" aria-hidden="true">{LANG_META[code].flag}</span>, LANG_META[code].name)
        )}
        {legacy && row(legacy.code, true, () => undefined, <span className="text-[20px]" aria-hidden="true">{legacy.flag}</span>, legacy.name)}
      </div>
      <p className="cpc-muted text-[13px] px-1">{t('languageHint')}</p>
    </div>
  );
};
