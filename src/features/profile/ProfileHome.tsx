import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Archive,
  Building2,
  ChevronRight,
  Crown,
  FileText,
  Globe,
  KeyRound,
  LogOut,
  MessageCircle,
  Moon,
  Shield,
  ShieldCheck,
  Sun,
  SunMoon,
  Tag,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { languages } from '../../lib/languages';
import { useLanguage } from '../../contexts/LanguageContext';
import { checkIsAppOwner } from '../../lib/ownerAccess';
import { getThemePref, setThemePref, type ThemePref } from '../../lib/theme';
import { hasProAccess } from '../../core/billing/access';

const THEMES: Array<{ id: ThemePref; labelKey: string; Icon: LucideIcon }> = [
  { id: 'dark', labelKey: 'themeDark', Icon: Moon },
  { id: 'light', labelKey: 'themeLight', Icon: Sun },
  { id: 'system', labelKey: 'themeAuto', Icon: SunMoon },
];


/** Profile section hub: identity, company, language, theme, subscription, legal, logout. */
export default function ProfileHome() {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const [theme, setTheme] = useState<ThemePref>(getThemePref());
  const [isOwner, setIsOwner] = useState(false);

  const { data: session } = useQuery({
    queryKey: ['session'],
    queryFn: async () => (await supabase.auth.getSession()).data.session,
  });
  const user = session?.user;

  const { data: company } = useQuery({
    queryKey: ['company_profile_name', user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from('company_profile')
        .select('company_name')
        .eq('user_id', user!.id)
        .maybeSingle();
      return data as { company_name?: string | null } | null;
    },
  });

  const { data: sub } = useQuery({
    queryKey: ['subscription', user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from('subscriptions')
        .select('status, plan, current_period_end, trial_end')
        .eq('user_id', user!.id)
        .maybeSingle();
      return data as { status?: string; plan?: string | null; trial_end?: string | null } | null;
    },
  });

  useEffect(() => {
    let alive = true;
    if (user?.id) void checkIsAppOwner(user.id).then((v) => alive && setIsOwner(v));
    return () => {
      alive = false;
    };
  }, [user?.id]);

  const lang = languages.find((l) => l.code === language);
  const displayName =
    (user?.user_metadata?.full_name as string | undefined) || user?.email?.split('@')[0] || '—';
  const subActive = hasProAccess(sub ?? null);

  const chooseTheme = (t: ThemePref) => {
    setTheme(t);
    setThemePref(t);
  };

  const logout = async () => {
    await supabase.auth.signOut();
    navigate('/login');
  };

  const rows: Array<{ label: string; value?: string; path: string; Icon: LucideIcon }> = [
    { label: t('personalData'), path: '/profile/personal', Icon: UserRound },
    { label: t('companyDetails'), value: company?.company_name || undefined, path: '/settings', Icon: Building2 },
    { label: t('securityLogin'), path: '/profile/security', Icon: KeyRound },
    { label: t('clients'), path: '/clients', Icon: Users },
    { label: t('archiveBackup'), path: '/profile/archive', Icon: Archive },
    { label: t('language'), value: lang ? `${lang.flag} ${lang.name}` : undefined, path: '/language', Icon: Globe },
    { label: t('priceList'), path: '/prices', Icon: Tag },
    { label: t('pdfEditor'), path: '/pdf-creator', Icon: FileText },
  ];
  const help: Array<{ label: string; path: string; Icon: LucideIcon }> = [
    { label: t('contactUs'), path: '/contact', Icon: MessageCircle },
    { label: t('community'), path: '/chat', Icon: Users },
    { label: t('privacy'), path: '/privacy', Icon: Shield },
    { label: t('terms'), path: '/terms', Icon: FileText },
    ...(isOwner ? [{ label: t('ownerCabinet'), path: '/owner', Icon: ShieldCheck }] : []),
  ];

  return (
    <div className="cpc-page flex flex-col gap-3 pb-4">
      <h1 className="text-[22px] font-bold pt-1" style={{ color: 'var(--m-text)' }}>
        {t('profileTitle')}
      </h1>

      <div className="m-hero flex items-center gap-3">
        <div
          className="w-14 h-14 rounded-full flex items-center justify-center text-[22px] font-bold shrink-0"
          style={{ background: 'var(--m-accent)', color: 'var(--m-on-accent)' }}
          aria-hidden="true"
        >
          {displayName.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <b className="block text-[18px] truncate" style={{ color: 'var(--m-text)' }}>
            {displayName}
          </b>
          <span className="block text-[13px] cpc-muted truncate">{user?.email}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={() => navigate('/paywall')}
        className="m-hero flex items-center gap-3 text-left cursor-pointer"
        style={{ borderColor: subActive ? 'var(--m-accent)' : 'var(--m-line)' }}
      >
        <Crown size={26} style={{ color: 'var(--m-accent)' }} />
        <span className="flex-1 min-w-0">
          <span className="block text-[12px] cpc-muted">{t('subscription')}</span>
          <b className="block text-[16px]" style={{ color: 'var(--m-text)' }}>
            MAISTRO PRO
          </b>
        </span>
        <span
          className="text-[12px] font-semibold px-2.5 py-1 rounded-full"
          style={
            subActive
              ? { background: 'var(--m-success)', color: '#fff' }
              : { background: 'var(--m-line)', color: 'var(--m-muted)' }
          }
        >
          {subActive ? (sub?.status === 'trialing' ? t('subTrial') : t('subActive')) : t('subInactive')}
        </span>
      </button>

      <div className="m-group">
        {rows.map(({ label, value, path, Icon }) => (
          <button key={path} type="button" className="m-row" onClick={() => navigate(path)}>
            <Icon size={20} style={{ color: 'var(--m-muted)' }} />
            <span className="flex-1 text-[15px]">{label}</span>
            {value ? <span className="cpc-muted text-[13px] truncate max-w-[45%]">{value}</span> : null}
            <ChevronRight size={18} className="cpc-muted shrink-0" />
          </button>
        ))}
      </div>

      <div className="m-hero">
        <span className="block text-[13px] cpc-muted mb-2">{t('theme')}</span>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl" style={{ background: 'var(--m-bg)' }}>
          {THEMES.map(({ id, labelKey, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => chooseTheme(id)}
              aria-pressed={theme === id}
              className="min-h-[44px] rounded-lg text-[14px] font-semibold border-0 cursor-pointer inline-flex items-center justify-center gap-1.5"
              style={
                theme === id
                  ? { background: 'var(--m-accent)', color: 'var(--m-on-accent)' }
                  : { background: 'transparent', color: 'var(--m-muted)' }
              }
            >
              <Icon size={16} />
              {t(labelKey)}
            </button>
          ))}
        </div>
      </div>

      <div className="m-group">
        {help.map(({ label, path, Icon }) => (
          <button key={path} type="button" className="m-row" onClick={() => navigate(path)}>
            <Icon size={20} style={{ color: 'var(--m-muted)' }} />
            <span className="flex-1 text-[15px]">{label}</span>
            <ChevronRight size={18} className="cpc-muted" />
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => void logout()}
        className="m-row m-group justify-center font-semibold"
        style={{ color: 'var(--m-danger)' }}
      >
        <LogOut size={18} /> {t('logout')}
      </button>
    </div>
  );
}
