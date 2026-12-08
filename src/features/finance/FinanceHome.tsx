import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Receipt,
  ScanLine,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useMoneySummary } from './useMoneySummary';
import { saveFile } from '../../lib/saveFile';
import { ShareButton } from '../../components/share/ShareButton';
import { formatCents } from '../../core/money';
import { incomeTaxReserve, monthlySeries, periodOf, summarize } from '../../core/finance/ledger';
import { useLanguage } from '../../contexts/LanguageContext';
import { docCategory } from '../../i18n/docs';

type PeriodKind = 'month' | 'quarter' | 'year';

const MONTH_SHORT = ['Січ', 'Лют', 'Бер', 'Кві', 'Тра', 'Чер', 'Лип', 'Сер', 'Вер', 'Жов', 'Лис', 'Гру'];
const MONTH_FULL = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const TAX_KEY = 'maistro-income-tax-rate';


function readRate(): number {
  const n = Number(localStorage.getItem(TAX_KEY));
  return Number.isFinite(n) && n > 0 && n <= 60 ? n : 0;
}

/** Finance: period totals in exact cents, VAT and tax reserve, charts, duplicate notes. */
export default function FinanceHome() {
  const navigate = useNavigate();
  const { t, language, locale } = useLanguage();
  const uk = language === 'uk';
  const eur = (c: number) => formatCents(c, 'EUR', locale);
  const catLabel = (c: string) => docCategory(c, language);
  const monthShort = (i: number) =>
    uk ? MONTH_SHORT[i] : new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, i, 15));
  const now = new Date();
  const [kind, setKind] = useState<PeriodKind>('month');
  const [year, setYear] = useState(now.getFullYear());
  const [index, setIndex] = useState(now.getMonth()); // month 0–11 or quarter 0–3
  const [rate, setRate] = useState<number>(readRate);
  const { entries, notes, unpaidTotal, unpaidCount, missingSources, isLoading } = useMoneySummary(now);

  const period = periodOf(kind, year, index);
  const sum = useMemo(() => summarize(entries, period), [entries, period.from, period.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const series = useMemo(() => monthlySeries(entries, year), [entries, year]);
  const reserve = incomeTaxReserve(sum, rate);
  const maxBar = Math.max(1, ...series.map((x) => Math.max(x.incomeCents, x.expenseCents)));
  const maxCat = Math.max(1, ...sum.byCategory.map((c) => c.cents));
  const merged = notes.filter((n) => n.type === 'merged');
  const possible = notes.filter((n) => n.type === 'possible_duplicate');

  const [exporting, setExporting] = useState<string | null>(null);
  const exportReport = async (format: 'pdf' | 'xlsx' | 'csv') => {
    setExporting(format);
    try {
      const { financeReportPdf, financeReportXlsx, financeReportCsv } = await import('../../lib/financeExport');
      const input = { entries, period, periodLabel: label, summary: sum, catLabel, lang: language };
      const file = format === 'pdf' ? await financeReportPdf(input) : format === 'xlsx' ? financeReportXlsx(input) : financeReportCsv(input);
      saveFile(file.blob, file.fileName);
    } finally {
      setExporting(null);
    }
  };

  const label = uk
    ? kind === 'year' ? `${year} рік` : kind === 'quarter' ? `${index + 1} квартал ${year}` : `${MONTH_FULL[index]} ${year}`
    : kind === 'year'
      ? String(year)
      : kind === 'quarter'
        ? `${t('quarterShort', { n: index + 1 })} ${year}`
        : new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(year, index, 15));

  const changeKind = (k: PeriodKind) => {
    setKind(k);
    setYear(now.getFullYear());
    setIndex(k === 'quarter' ? Math.floor(now.getMonth() / 3) : now.getMonth());
  };
  const shift = (d: number) => {
    if (kind === 'year') return setYear((y) => y + d);
    const size = kind === 'quarter' ? 4 : 12;
    const total = year * size + index + d;
    setYear(Math.floor(total / size));
    setIndex(((total % size) + size) % size);
  };

  const links: Array<{ label: string; hint?: string; path: string; Icon: LucideIcon }> = [
    { label: t('finInvoices'), path: '/invoices', Icon: FileText },
    { label: t('finUnpaid'), hint: unpaidCount ? `${unpaidCount} · ${eur(Math.round(unpaidTotal * 100))}` : undefined, path: '/invoices?status=unpaid', Icon: Banknote },
    { label: t('finPayments'), path: '/payments', Icon: Wallet },
    { label: t('finExpenses'), path: '/expenses', Icon: ArrowDownCircle },
    { label: t('finReceipts'), path: '/receipts', Icon: Receipt },
    { label: t('finScan'), path: '/scan', Icon: ScanLine },
  ];

  return (
    <div className="cpc-page flex flex-col gap-3 pb-4">
      <h1 className="text-[22px] font-bold pt-1" style={{ color: 'var(--m-text)' }}>
        {t('navFinance')}
      </h1>

      <div className="m-hero text-center">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl mb-3" style={{ background: 'var(--m-bg)' }} role="tablist">
          {(['month', 'quarter', 'year'] as PeriodKind[]).map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              onClick={() => changeKind(p)}
              className="min-h-[40px] rounded-lg text-[14px] font-semibold border-0 cursor-pointer"
              style={kind === p ? { background: 'var(--m-accent)', color: 'var(--m-on-accent)' } : { background: 'transparent', color: 'var(--m-muted)' }}
              aria-selected={kind === p}
            >
              {t(p === 'month' ? 'periodMonth' : p === 'quarter' ? 'periodQuarter' : 'periodYear')}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between">
          <button type="button" className="w-10 h-10 flex items-center justify-center rounded-lg border-0 cursor-pointer" style={{ background: 'var(--m-bg)', color: 'var(--m-text)' }} onClick={() => shift(-1)} aria-label={t('prevPeriod')}>
            <ChevronLeft size={18} />
          </button>
          <span className="cpc-muted text-[13px]" aria-live="polite">{label}</span>
          <button type="button" className="w-10 h-10 flex items-center justify-center rounded-lg border-0 cursor-pointer" style={{ background: 'var(--m-bg)', color: 'var(--m-text)' }} onClick={() => shift(1)} aria-label={t('nextPeriod')}>
            <ChevronRight size={18} />
          </button>
        </div>
        <small className="cpc-card-label block mt-2">{t('netEarnings')}</small>
        <b
          className="block text-[34px] leading-tight font-bold tabular-nums"
          style={{ color: sum.netCents >= 0 ? 'var(--m-success)' : 'var(--m-danger)' }}
          data-testid="net"
        >
          {isLoading ? '…' : eur(sum.netCents)}
        </b>
      </div>

      {missingSources.length > 0 && (
        <p className="cpc-muted text-[12px]">{t('cantRead', { list: missingSources.join(', ') })}</p>
      )}

      <div className="m-group">
        <div className="m-row" style={{ cursor: 'default' }}>
          <ArrowUpCircle size={22} style={{ color: 'var(--m-success)' }} />
          <span className="flex-1">{t('received')}</span>
          <b className="tabular-nums" data-testid="income">{eur(sum.incomeCents)}</b>
        </div>
        <div className="m-row" style={{ cursor: 'default' }}>
          <ArrowDownCircle size={22} style={{ color: 'var(--m-danger)' }} />
          <span className="flex-1">{t('finExpenses')}</span>
          <b className="tabular-nums" data-testid="expenses">{eur(sum.expenseCents)}</b>
        </div>
      </div>

      <div className="cpc-card flex flex-col gap-1.5 text-[14px]" aria-label={t('taxes')}>
        <b className="text-[15px]" style={{ color: 'var(--m-text)' }}>{t('taxesEstimate')}</b>
        <div className="flex justify-between"><span className="cpc-muted">{t('vatInInvoices')}</span><span className="tabular-nums">{eur(sum.vatOutCents)}</span></div>
        <div className="flex justify-between"><span className="cpc-muted">{t('vatInExpenses')}</span><span className="tabular-nums">{eur(sum.vatInCents)}</span></div>
        <div className="flex justify-between font-semibold">
          <span>{sum.vatBalanceCents >= 0 ? t('vatDue') : t('vatRefund')}</span>
          <span className="tabular-nums" data-testid="vat-balance">{eur(Math.abs(sum.vatBalanceCents))}</span>
        </div>
        <label className="flex items-center justify-between gap-2 mt-1">
          <span className="cpc-muted">{t('incomeTaxRate')}</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={60}
            step={0.5}
            value={rate || ''}
            placeholder="0"
            className="m-input !w-24 !min-h-[40px] text-right"
            aria-label={t('incomeTaxRate')}
            onChange={(e) => {
              const v = Math.min(60, Math.max(0, Number(e.target.value) || 0));
              setRate(v);
              localStorage.setItem(TAX_KEY, String(v));
            }}
          />
        </label>
        {rate > 0 && (
          <div className="flex justify-between font-semibold">
            <span>{t('setAsideTax')}</span>
            <span className="tabular-nums" data-testid="tax-reserve">{eur(reserve)}</span>
          </div>
        )}
        <p className="cpc-muted text-[11px]">
          {t('taxDisclaimer')}
        </p>
      </div>

      {sum.byCategory.length > 0 && (
        <div className="cpc-card" aria-label={t('byCategory')}>
          <b className="text-[15px]" style={{ color: 'var(--m-text)' }}>{t('byCategory')}</b>
          <div className="flex flex-col gap-2 mt-2">
            {sum.byCategory.map((c) => (
              <div key={c.category} className="text-[13px]">
                <div className="flex justify-between"><span>{catLabel(c.category)}</span><span className="tabular-nums">{eur(c.cents)}</span></div>
                <div className="h-2 rounded mt-1" style={{ background: 'var(--m-bg)' }}>
                  <div className="h-2 rounded" style={{ width: `${(c.cents / maxCat) * 100}%`, background: 'var(--m-accent)' }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="m-hero">
        <b className="text-[14px] font-semibold" style={{ color: 'var(--m-text)' }}>{t('trendYear', { year })}</b>
        <div className="flex items-end gap-1.5 h-32 mt-3" role="img" aria-label={t('trendAria', { year })}>
          {series.map((x, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0">
              <div className="w-full flex items-end gap-[2px] h-24">
                <div className="flex-1 rounded-t" style={{ height: `${(x.incomeCents / maxBar) * 100}%`, background: 'var(--m-success)' }} title={`${t('income')} ${eur(x.incomeCents)}`} />
                <div className="flex-1 rounded-t" style={{ height: `${(x.expenseCents / maxBar) * 100}%`, background: 'var(--m-danger)' }} title={`${t('finExpenses')} ${eur(x.expenseCents)}`} />
              </div>
              <span className="text-[10px] cpc-muted">{monthShort(i)}</span>
            </div>
          ))}
        </div>
        <div className="flex gap-4 mt-2 text-[11px] cpc-muted">
          <span className="inline-flex items-center gap-1"><i className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: 'var(--m-success)' }} /> {t('income')}</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: 'var(--m-danger)' }} /> {t('finExpenses')}</span>
        </div>
      </div>

      <div className="cpc-card" aria-label={t('periodReport')}>
        <b className="text-[15px]" style={{ color: 'var(--m-text)' }}>{t('periodReport')}: {label}</b>
        <div className="grid grid-cols-3 gap-2 mt-2">
          {(['pdf', 'xlsx', 'csv'] as const).map((f) => (
            <button
              key={f}
              type="button"
              className="m-btn !min-h-[44px] !text-[14px]"
              disabled={!!exporting || isLoading}
              onClick={() => void exportReport(f)}
            >
              <Download size={16} /> {f === 'pdf' ? 'PDF' : f === 'xlsx' ? 'Excel' : 'CSV'}
            </button>
          ))}
        </div>
        <ShareButton
          className="m-btn m-btn--accent !min-h-[44px] !text-[14px] mt-2"
          label={t('shareReport')}
          disabled={isLoading}
          make={async () => {
            const { financeReportPdf } = await import('../../lib/financeExport');
            const f = await financeReportPdf({ entries, period, periodLabel: label, summary: sum, catLabel, lang: language });
            return { ...f, title: t('financeReportTitle', { period: label }) };
          }}
        />
      </div>

      {(merged.length > 0 || possible.length > 0) && (
        <div className="cpc-card text-[13px]" aria-label={t('dupCheck')}>
          <b className="flex items-center gap-1.5 text-[14px]" style={{ color: 'var(--m-text)' }}>
            <AlertTriangle size={16} style={{ color: 'var(--m-accent)' }} /> {t('dupCheck')}
          </b>
          {merged.length > 0 && (
            <p className="cpc-muted mt-1">{t('dupMerged', { n: merged.length })}</p>
          )}
          {possible.length > 0 && (
            <>
              <p className="mt-1" style={{ color: 'var(--m-text)' }}>{t('dupPossible')}</p>
              <ul className="mt-1 space-y-0.5">
                {possible.slice(0, 5).map((n) => (
                  <li key={n.ids.join('-')} className="cpc-muted">{n.label} · {eur(n.cents)}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <div className="m-group">
        {links.map(({ label: l, hint, path, Icon }) => (
          <button key={path} type="button" className="m-row" onClick={() => navigate(path)}>
            <Icon size={20} style={{ color: 'var(--m-accent)' }} />
            <span className="flex-1 text-[15px]">{l}</span>
            {hint ? <span className="cpc-muted text-[13px] tabular-nums">{hint}</span> : null}
            <ChevronRight size={18} className="cpc-muted" />
          </button>
        ))}
      </div>
    </div>
  );
}
