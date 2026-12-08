import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  ChevronRight,
  FileText,
  Receipt,
  ScanLine,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { formatEur, useMoneySummary } from './useMoneySummary';

type Period = 'month' | 'year';

const MONTH_SHORT = ['Січ', 'Лют', 'Бер', 'Кві', 'Тра', 'Чер', 'Лип', 'Сер', 'Вер', 'Жов', 'Лис', 'Гру'];

/** Finance section hub: period totals, month chart, entry points to legacy money pages. */
export default function FinanceHome() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState<Period>('month');
  const { money, unpaidTotal, isLoading } = useMoneySummary();
  const now = new Date();
  const m = now.getMonth();

  const income = period === 'month' ? money.months[m]?.income ?? 0 : money.received;
  const expenses = period === 'month' ? money.months[m]?.expenses ?? 0 : money.spent;
  const net = income - expenses;

  const shown = money.months.slice(0, m + 1);
  const maxBar = Math.max(1, ...shown.map((x) => Math.max(x.income, x.expenses)));

  const links: Array<{ label: string; hint?: string; path: string; Icon: LucideIcon }> = [
    { label: 'Рахунки', path: '/invoices', Icon: FileText },
    { label: 'Неоплачені рахунки', hint: formatEur(unpaidTotal), path: '/invoices?status=unpaid', Icon: Banknote },
    { label: 'Платежі', path: '/payments', Icon: Wallet },
    { label: 'Витрати', path: '/expenses', Icon: ArrowDownCircle },
    { label: 'Чеки', path: '/receipts', Icon: Receipt },
    { label: 'Сканувати чек', path: '/scan', Icon: ScanLine },
  ];

  return (
    <div className="cpc-page flex flex-col gap-3 pb-4">
      <h1 className="text-[22px] font-bold pt-1" style={{ color: 'var(--m-text)' }}>
        Фінанси
      </h1>

      <div className="m-hero text-center">
        <small className="cpc-card-label">Чистий заробіток</small>
        <b
          className="block text-[36px] leading-tight font-bold tabular-nums"
          style={{ color: net >= 0 ? 'var(--m-success)' : 'var(--m-danger)' }}
        >
          {isLoading ? '…' : formatEur(net)}
        </b>
        <span className="cpc-muted text-[12px]">
          {period === 'month' ? `${MONTH_SHORT[m]} ${now.getFullYear()}` : `${now.getFullYear()} рік`}
        </span>

        <div className="grid grid-cols-2 gap-1 mt-3 p-1 rounded-xl" style={{ background: 'var(--m-bg)' }}>
          {(['month', 'year'] as Period[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className="min-h-[40px] rounded-lg text-[14px] font-semibold border-0 cursor-pointer"
              style={
                period === p
                  ? { background: 'var(--m-accent)', color: 'var(--m-on-accent)' }
                  : { background: 'transparent', color: 'var(--m-muted)' }
              }
              aria-pressed={period === p}
            >
              {p === 'month' ? 'Місяць' : 'Рік'}
            </button>
          ))}
        </div>
      </div>

      <div className="m-group">
        <div className="m-row" style={{ cursor: 'default' }}>
          <ArrowUpCircle size={22} style={{ color: 'var(--m-success)' }} />
          <span className="flex-1">Отримано</span>
          <b className="tabular-nums">{formatEur(income)}</b>
        </div>
        <div className="m-row" style={{ cursor: 'default' }}>
          <ArrowDownCircle size={22} style={{ color: 'var(--m-danger)' }} />
          <span className="flex-1">Витрати</span>
          <b className="tabular-nums">{formatEur(expenses)}</b>
        </div>
      </div>

      <div className="m-hero">
        <b className="text-[14px] font-semibold" style={{ color: 'var(--m-text)' }}>
          Динаміка {now.getFullYear()}
        </b>
        <div className="flex items-end gap-1.5 h-32 mt-3" role="img" aria-label="Дохід і витрати за місяцями">
          {shown.map((x, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0">
              <div className="w-full flex items-end gap-[2px] h-24">
                <div
                  className="flex-1 rounded-t"
                  style={{ height: `${(x.income / maxBar) * 100}%`, background: 'var(--m-success)' }}
                  title={`Дохід ${formatEur(x.income)}`}
                />
                <div
                  className="flex-1 rounded-t"
                  style={{ height: `${(x.expenses / maxBar) * 100}%`, background: 'var(--m-danger)' }}
                  title={`Витрати ${formatEur(x.expenses)}`}
                />
              </div>
              <span className="text-[10px] cpc-muted">{MONTH_SHORT[i]}</span>
            </div>
          ))}
        </div>
        <div className="flex gap-4 mt-2 text-[11px] cpc-muted">
          <span className="inline-flex items-center gap-1">
            <i className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: 'var(--m-success)' }} /> Дохід
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: 'var(--m-danger)' }} /> Витрати
          </span>
        </div>
      </div>

      <div className="m-group">
        {links.map(({ label, hint, path, Icon }) => (
          <button key={path} type="button" className="m-row" onClick={() => navigate(path)}>
            <Icon size={20} style={{ color: 'var(--m-accent)' }} />
            <span className="flex-1 text-[15px]">{label}</span>
            {hint ? <span className="cpc-muted text-[13px] tabular-nums">{hint}</span> : null}
            <ChevronRight size={18} className="cpc-muted" />
          </button>
        ))}
      </div>
    </div>
  );
}
