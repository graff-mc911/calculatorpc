import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import {
  CpcStatusBadge,
  invoiceStatusLabel,
  invoiceStatusTone,
  projectStatusLabel,
  projectStatusTone,
} from '../components/cpc/CpcStatusBadge';
import { useQuickActionHandlers } from '../components/QuickActionsContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToastContext } from '../contexts/ToastContext';
import { supabase } from '../lib/supabase';
import { withoutTrashed } from '../lib/clientsApi';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Calculator, ChevronRight, Plus, ScanLine, X } from 'lucide-react';
import { useMoneySummary, formatEur } from '../features/finance/useMoneySummary';
import { getLastProjectId } from '../lib/lastProject';
import { resolveInvoiceStatus } from '../lib/invoiceFromProject';
import { isActiveStatus } from '../core/projects/status';
import {
  createProject,
  listProjects,
  ProjectsSchemaMissingError,
  type Project,
} from '../lib/projectsApi';

export const Home: React.FC = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { showSuccess, showError } = useToastContext();

  const [projectOpen, setProjectOpen] = useState(false);
  const [name, setName] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientName, setClientName] = useState('');
  const [address, setAddress] = useState('');
  const [currency, setCurrency] = useState('EUR');

  const { userId, incomeInvoices, money, unpaidTotal } = useMoneySummary();
  const nowMonth = new Date().getMonth();
  const monthIncome = money.months[nowMonth]?.income ?? 0;
  const monthNet = monthIncome - (money.months[nowMonth]?.expenses ?? 0);

  const { data: clients = [] } = useQuery({
    queryKey: ['clients-count', userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .eq('user_id', userId || '')
        .order('name');
      if (error) throw error;
      return withoutTrashed(data || []);
    },
    enabled: !!userId,
  });

  const { data: projects = [] } = useQuery({
    queryKey: ['projects', userId],
    enabled: !!userId,
    queryFn: listProjects,
    retry: false,
  });

  const recentInvoices = incomeInvoices.slice(0, 5);

  const formatAmount = (v: number) => formatEur(v, 2);
  const formatAmountShort = (v: number) => formatEur(v, 0);
  const activeProjects = (projects as Project[]).filter(
    (p) => isActiveStatus(p.status) && !p.deleted_at,
  ).slice(0, 3);

  const createMut = useMutation({
    mutationFn: () =>
      createProject({
        name,
        client_id: clientId || null,
        client_name: clientName || null,
        address: address || null,
        currency,
      }),
    onSuccess: (project) => {
      showSuccess(t('projectCreated') || 'Проект створено');
      qc.invalidateQueries({ queryKey: ['projects'] });
      setProjectOpen(false);
      setName('');
      setClientId('');
      setClientName('');
      setAddress('');
      navigate(`/projects/${project.id}`);
    },
    onError: (err) => {
      if (err instanceof ProjectsSchemaMissingError) {
        showError(t('projectsSchemaMissing') || 'Apply Supabase migration for projects');
        return;
      }
      showError(t('projectCreateFailed') || 'Не вдалося створити проект');
    },
  });

  const onPickClient = (id: string) => {
    setClientId(id);
    const c = clients.find((x: { id: string }) => x.id === id);
    if (c) {
      setClientName(c.name || '');
      if (c.address) setAddress(c.address);
    } else {
      setClientName('');
    }
  };

  const resolveTargetProject = (): Project | null => {
    const list = projects as Project[];
    if (!list.length) return null;
    const last = getLastProjectId();
    if (last) {
      const found = list.find((p) => p.id === last);
      if (found) return found;
    }
    return list[0] || null;
  };

  const goProjectAction = (add: 'work' | 'expense' | 'prepayment') => {
    const p = resolveTargetProject();
    if (!p) {
      showError('Спочатку створіть об’єкт');
      navigate('/projects');
      return;
    }
    navigate(`/projects/${p.id}?add=${add}`);
  };

  useQuickActionHandlers({
    onWork: () => goProjectAction('work'),
    onExpense: () => goProjectAction('expense'),
    onAdvance: () => goProjectAction('prepayment'),
    onPdf: () => navigate('/pdf-creator'),
  });

  return (
    <div className="cpc-page flex flex-col gap-2 pb-4">
      {/* Hero: this month */}
      <div className="m-hero">
        <small className="cpc-card-label">Мій дохід за місяць</small>
        <b className="block text-[34px] leading-tight font-bold tabular-nums" style={{ color: 'var(--cpc-text)' }}>
          {formatAmountShort(monthIncome)}
        </b>
        <span className="text-[12px]" style={{ color: monthNet >= 0 ? 'var(--m-success)' : 'var(--m-danger)' }}>
          Чистий за місяць: {formatAmount(monthNet)}
        </span>
      </div>

      {/* Three primary actions */}
      <div className="grid grid-cols-3 gap-2">
        <button type="button" className="m-action m-action--success" onClick={() => setProjectOpen(true)}>
          <Plus size={28} strokeWidth={2.25} />
          <span>Новий об’єкт</span>
        </button>
        <button type="button" className="m-action m-action--accent" onClick={() => navigate('/calculator')}>
          <Calculator size={28} strokeWidth={2} />
          <span>Розрахувати</span>
        </button>
        <button type="button" className="m-action" onClick={() => navigate('/scan')}>
          <ScanLine size={28} strokeWidth={2} />
          <span>Сканувати чек</span>
        </button>
      </div>

      {/* Active objects */}
      <div className="flex items-center justify-between px-0.5 mt-1">
        <b className="font-semibold text-[14px]" style={{ color: 'var(--cpc-text)' }}>
          Активні об’єкти
        </b>
        <button
          type="button"
          onClick={() => navigate('/projects')}
          className="cpc-copper text-[12px] font-medium bg-transparent border-0 cursor-pointer inline-flex items-center"
        >
          Усі об’єкти <ChevronRight size={14} />
        </button>
      </div>
      {activeProjects.length === 0 ? (
        <div className="cpc-card text-center py-4">
          <p className="cpc-muted text-sm">Активних об’єктів немає</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {activeProjects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => navigate(`/projects/${p.id}`)}
              className="cpc-card w-full text-left flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <span className="block text-[14px] font-medium truncate" style={{ color: 'var(--cpc-text)' }}>
                  {p.name}
                </span>
                {p.address ? (
                  <span className="block text-[12px] truncate cpc-muted">{p.address}</span>
                ) : null}
                <div className="mt-1.5">
                  <CpcStatusBadge label={projectStatusLabel(p.status)} tone={projectStatusTone(p.status)} />
                </div>
              </div>
              <ChevronRight size={18} className="shrink-0 cpc-muted" />
            </button>
          ))}
        </div>
      )}

      {/* Stats — 2×2 mobile, 4-up on desktop */}
      <b className="font-semibold text-[14px] px-0.5 mt-1" style={{ color: 'var(--cpc-text)' }}>
        {new Date().getFullYear()}
      </b>
      <div className="grid grid-cols-2 gap-2 cpc-desk-stats">
        <button
          type="button"
          className="cpc-card text-left"
          onClick={() => navigate('/invoices?status=unpaid')}
        >
          <small className="cpc-card-label">Неоплачено</small>
          <b className="block text-[16px] font-semibold cpc-copper tabular-nums">
            {formatAmountShort(unpaidTotal)}
          </b>
        </button>
        <button
          type="button"
          className="cpc-card text-left"
          onClick={() => navigate('/invoices?status=paid')}
        >
          <small className="cpc-card-label">Отримано</small>
          <b className="block text-[16px] font-semibold tabular-nums" style={{ color: 'var(--cpc-text)' }}>
            {formatAmountShort(money.received)}
          </b>
        </button>
        <button
          type="button"
          className="cpc-card text-left"
          onClick={() => navigate('/expenses')}
        >
          <small className="cpc-card-label">Витрачено</small>
          <b className="block text-[16px] font-semibold tabular-nums" style={{ color: 'var(--cpc-text)' }}>
            {formatAmountShort(money.spent)}
          </b>
        </button>
        <div className="cpc-card text-left">
          <small className="cpc-card-label">Чистий прибуток</small>
          <b className="block text-[16px] font-semibold cpc-copper tabular-nums">
            {formatAmountShort(money.profit)}
          </b>
        </div>
      </div>

      {/* Recent invoices */}
      <div className="flex items-center justify-between px-0.5 mt-0.5">
        <b className="font-medium text-[13px]" style={{ color: 'var(--cpc-text)' }}>
          Останні рахунки
        </b>
        <button
          type="button"
          onClick={() => navigate('/invoices')}
          className="cpc-copper text-[12px] font-medium bg-transparent border-0 cursor-pointer"
        >
          Усі
        </button>
      </div>

      {recentInvoices.length === 0 ? (
        <div className="cpc-card text-center py-6">
          <p className="cpc-muted text-sm mb-3">{t('noInvoicesYet') || 'Рахунків ще немає'}</p>
          <button
            type="button"
            className="cpc-btn-primary min-h-[44px]"
            onClick={() => navigate('/invoices/new')}
          >
            Новий рахунок
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 cpc-desk-list">
        {recentInvoices.map((inv) => {
          const docNo = inv.document_number || inv.document_no || '—';
          const client =
            (inv.clients as { name?: string } | null)?.name ||
            inv.client_name ||
            t('noClient') ||
            '—';
          const resolved = resolveInvoiceStatus(inv.status || 'draft', inv.due_date);
          return (
            <button
              key={inv.id}
              type="button"
              onClick={() => navigate(`/invoices/${inv.id}/view`)}
              className="cpc-card w-full text-left"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-[13px] font-medium truncate"
                  style={{ color: 'var(--cpc-text)' }}
                >
                  № {docNo} · {client}
                </span>
                <b
                  className="font-semibold tabular-nums shrink-0 text-[14px]"
                  style={{ color: 'var(--cpc-text)' }}
                >
                  {formatAmountShort(Number(inv.total_gross || 0))}
                </b>
              </div>
              <div className="mt-1.5">
                <CpcStatusBadge
                  label={invoiceStatusLabel(resolved)}
                  tone={invoiceStatusTone(resolved)}
                />
              </div>
            </button>
          );
        })}
        </div>
      )}

      <AnimatePresence>
        {projectOpen && (
          <motion.div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 px-2 pb-2 sm:pb-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setProjectOpen(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[var(--cpc-shell-max)] md:max-w-[480px] p-4"
              style={{
                background: 'var(--cpc-card)',
                border: '1px solid var(--cpc-line)',
                borderRadius: 16,
              }}
            >
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold" style={{ color: 'var(--cpc-text)' }}>
                  Новий об’єкт
                </h2>
                <button
                  type="button"
                  onClick={() => setProjectOpen(false)}
                  className="w-11 h-11 flex items-center justify-center bg-transparent border-0"
                  style={{ color: 'var(--cpc-muted)' }}
                  aria-label={t('cancel') || 'Скасувати'}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="space-y-3">
                <Input
                  label="Назва"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Наприклад, Квартира…"
                />
                {clients.length > 0 && (
                  <Select
                    label="Клієнт"
                    value={clientId}
                    onChange={(e) => onPickClient(e.target.value)}
                  >
                    <option value="">Без клієнта / свій</option>
                    {clients.map((c: { id: string; name: string }) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
                <Input
                  label="Ім’я клієнта"
                  value={clientName}
                  onChange={(e) => {
                    setClientName(e.target.value);
                    if (clientId) setClientId('');
                  }}
                />
                <Input
                  label="Адреса"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
                <Input
                  label="Валюта"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase().slice(0, 3))}
                />
                <Button
                  className="w-full min-h-[48px]"
                  style={{ background: 'var(--cpc-copper)', color: 'var(--cpc-on-copper)' }}
                  disabled={!name.trim() || createMut.isPending}
                  onClick={() => createMut.mutate()}
                >
                  {createMut.isPending ? 'Збереження…' : 'Зберегти'}
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
