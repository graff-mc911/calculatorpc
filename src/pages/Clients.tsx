import { fetchAllPages, fetchByIds } from '../lib/paginate';
import React, { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, Phone, Trash2, Users } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CpcPageHeader } from '../components/cpc/CpcPageHeader';
import { CpcSearch } from '../components/cpc/CpcSearch';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useLanguage } from '../contexts/LanguageContext';
import { useToastContext } from '../contexts/ToastContext';
import {
  emptyClientStats,
  mailtoHref,
  telHref,
  type ClientMoneyStats,
} from '../lib/clientContact';
import { formatCurrency } from '../lib/moneyMask';
import { offlineStore } from '../lib/offlineStore';
import { computeProjectMetrics } from '../lib/projectMetrics';
import { listProjects, type Project } from '../lib/projectsApi';
import { supabase } from '../lib/supabase';
import { trashClient, withoutTrashed } from '../lib/clientsApi';

function clientInitials(name?: string | null) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

type Client = {
  id: string;
  user_id?: string;
  client_number?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  deleted_at?: string | null;
};

function formatCompact(value: number, currency = 'EUR') {
  const n = Number.isFinite(value) ? value : 0;
  if (Math.abs(n - Math.round(n)) < 0.005) {
    return formatCurrency(Math.round(n), currency).replace(/,00(?=\s)/, '');
  }
  return formatCurrency(n, currency);
}

export const Clients: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { showSuccess, showError } = useToastContext();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [clientToDelete, setClientToDelete] = useState<{ id: string; name: string } | null>(
    null
  );

  const { data: session } = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      return data.session;
    },
  });

  const { data: clients = [], isLoading } = useQuery<Client[]>({
    queryKey: ['clients', session?.user?.id],
    queryFn: async () => {
      const userId = session?.user?.id || '';
      if (!userId) return [];
      if (!navigator.onLine) return (await offlineStore.getClients(userId)) as unknown as Client[];

      const { data, error } = await fetchAllPages((from, to) =>
        supabase
          .from('clients')
          .select('*')
          .eq('user_id', userId)
          .order('name', { ascending: true })
          .order('id')
          .range(from, to),
      );

      if (error) {
        console.error('Помилка завантаження клієнтів:', error);
        return (await offlineStore.getClients(userId)) as unknown as Client[];
      }
      const rows = withoutTrashed((data as Client[]) || []);
      await offlineStore.saveClients(rows);
      return rows;
    },
    enabled: !!session?.user?.id,
  });

  const { data: projects = [] } = useQuery({
    queryKey: ['projects', session?.user?.id],
    enabled: !!session?.user?.id,
    queryFn: listProjects,
    retry: false,
  });

  const projectIds = useMemo(() => (projects as Project[]).map((p) => p.id), [projects]);

  const { data: workByProject = {} } = useQuery({
    queryKey: ['projects-work-summary', session?.user?.id, projectIds.join(',')],
    enabled: !!session?.user?.id && projectIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('project_work_items')
        .select('project_id, quantity, unit_price')
        .in('project_id', projectIds);
      if (error) throw error;
      const map: Record<string, Array<{ quantity: number; unit_price: number }>> = {};
      for (const row of data || []) {
        const pid = row.project_id as string;
        if (!map[pid]) map[pid] = [];
        map[pid].push({
          quantity: Number(row.quantity),
          unit_price: Number(row.unit_price),
        });
      }
      return map;
    },
  });

  const { data: moneyByProject = {} } = useQuery({
    queryKey: ['projects-money-summary', session?.user?.id, projectIds.join(',')],
    enabled: !!session?.user?.id && projectIds.length > 0,
    queryFn: async () => {
      // many objects → split the id list (URL length) and page past 1000 rows
      const [exp, prep] = await Promise.all([
        fetchByIds<{ project_id: string; amount: number }>(projectIds, (ids, from, to) =>
          supabase.from('project_expenses').select('project_id, amount').in('project_id', ids).order('id').range(from, to),
        ),
        fetchByIds<{ project_id: string; amount: number }>(projectIds, (ids, from, to) =>
          supabase.from('project_prepayments').select('project_id, amount').in('project_id', ids).order('id').range(from, to),
        ),
      ]);
      if (exp.error) throw exp.error;
      if (prep.error) throw prep.error;
      const map: Record<
        string,
        { expenses: { amount: number }[]; prepayments: { amount: number }[] }
      > = {};
      for (const id of projectIds) map[id] = { expenses: [], prepayments: [] };
      for (const row of exp.data || []) {
        map[row.project_id as string]?.expenses.push({ amount: Number(row.amount) });
      }
      for (const row of prep.data || []) {
        map[row.project_id as string]?.prepayments.push({ amount: Number(row.amount) });
      }
      return map;
    },
  });

  const { data: invoices = [] } = useQuery({
    queryKey: ['invoices-client-rollups', session?.user?.id],
    enabled: !!session?.user?.id,
    queryFn: async () => {
      const { data, error } = await fetchAllPages((from, to) =>
        supabase
          .from('invoices')
          .select('id, client_id, status, total_gross, gross_total')
          .eq('user_id', session!.user!.id)
          .order('id')
          .range(from, to),
      );
      if (error) throw error;
      return data || [];
    },
  });

  const statsByClient = useMemo(() => {
    const map = new Map<string, ClientMoneyStats>();
    for (const c of clients) map.set(c.id, emptyClientStats());

    for (const p of projects as Project[]) {
      if (!p.client_id || !map.has(p.client_id)) continue;
      const stats = map.get(p.client_id)!;
      stats.projectCount += 1;
      const metrics = computeProjectMetrics(
        workByProject[p.id] || [],
        moneyByProject[p.id]?.expenses || [],
        moneyByProject[p.id]?.prepayments || [],
        Number(p.expense_budget) || 0
      );
      stats.received += metrics.received;
      stats.debt += metrics.balanceDue;
    }

    for (const inv of invoices) {
      const cid = inv.client_id as string | null;
      if (!cid || !map.has(cid)) continue;
      map.get(cid)!.invoiceCount += 1;
    }

    return map;
  }, [clients, projects, workByProject, moneyByProject, invoices]);

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const userId = session?.user?.id;
      if (!userId) throw new Error('Користувач не авторизований');
      await trashClient(id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['clients'] });
      showSuccess('Клієнта переміщено в кошик (Профіль → Архів)');
      setDeleteDialogOpen(false);
      setClientToDelete(null);
    },
    onError: (error: any) => {
      showError(error?.message || t('errorDeletingClient') || 'Не вдалося видалити контакт');
    },
  });

  const handleDeleteClick = useCallback((e: React.MouseEvent, id: string, name: string) => {
    e.stopPropagation();
    setClientToDelete({ id, name });
    setDeleteDialogOpen(true);
  }, []);

  const filteredClients = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return clients;
    return clients.filter((client) =>
      [client.name, client.email, client.phone, client.address, client.client_number]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [clients, search]);

  return (
    <div className="cpc-page pb-6">
      <CpcPageHeader title="Клієнти" onNew={() => navigate('/clients/new')} newLabel="Новий" />
      <CpcSearch
        value={search}
        onChange={setSearch}
        placeholder="Пошук за іменем або телефоном"
      />

      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="cpc-card h-20 animate-pulse" />
          ))}
        </div>
      ) : filteredClients.length === 0 ? (
        <div className="cpc-card text-center py-12">
          <Users size={28} className="mx-auto mb-3 cpc-copper" />
          <p className="text-[15px] font-medium mb-1" style={{ color: 'var(--cpc-text)' }}>
            {search ? 'Нічого не знайдено' : 'Клієнтів ще немає'}
          </p>
          <p className="cpc-muted text-sm mb-4">Простий контакт для проектів</p>
          {!search && (
            <button
              type="button"
              onClick={() => navigate('/clients/new')}
              className="cpc-btn-primary min-h-[44px] px-5"
            >
              Додати клієнта
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2 cpc-desk-list">
          {filteredClients.map((client) => {
            const stats = statsByClient.get(client.id) || emptyClientStats();
            const call = telHref(client.phone);
            const mail = mailtoHref(client.email);
            const overdue = stats.debt > 0;
            return (
              <article
                key={client.id}
                className="cpc-card cursor-pointer active:scale-[0.99] transition-transform"
                onClick={() => navigate(`/clients/${client.id}`)}
              >
                <div className="flex items-center gap-2.5">
                  <div className="cpc-avatar" aria-hidden>
                    {clientInitials(client.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2
                      className="text-[14px] font-semibold truncate"
                      style={{ color: 'var(--cpc-text)' }}
                    >
                      {client.name || '—'}
                    </h2>
                    <p className="cpc-muted text-[12px] mt-0.5 tabular-nums truncate">
                      {client.phone || client.email || '—'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <b
                      className="block text-[14px] font-semibold tabular-nums"
                      style={{ color: overdue ? '#f0a8a8' : 'var(--cpc-text)' }}
                    >
                      {formatCompact(stats.debt)}
                    </b>
                    <span
                      className="text-[10px]"
                      style={{ color: overdue ? '#f0a8a8' : 'var(--cpc-muted)' }}
                    >
                      {overdue ? 'прострочено' : 'до сплати'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 mt-2.5 pt-2" style={{ borderTop: '1px solid var(--cpc-line)' }}>
                  <span className="cpc-muted text-[11px]">
                    {stats.projectCount} проекти · {stats.invoiceCount} рахунки
                  </span>
                  <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                    {call && (
                      <a href={call} className="cpc-icon-btn" aria-label="Подзвонити">
                        <Phone size={14} />
                      </a>
                    )}
                    {mail && (
                      <a href={mail} className="cpc-icon-btn" aria-label="Написати">
                        <Mail size={14} />
                      </a>
                    )}
                    <button
                      type="button"
                      className="cpc-icon-btn"
                      aria-label={`Видалити ${client.name || 'клієнта'}`}
                      onClick={(e) => handleDeleteClick(e, client.id, client.name || '—')}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={deleteDialogOpen}
        onClose={() => {
          setDeleteDialogOpen(false);
          setClientToDelete(null);
        }}
        onConfirm={() => {
          if (clientToDelete) deleteMutation.mutate(clientToDelete.id);
        }}
        title={t('deleteClient') || 'Видалити контакт'}
        description={`Перемістити «${clientToDelete?.name}» у кошик? Об’єкти й рахунки залишаться, клієнта можна відновити в Профіль → Архів.`}
      />
    </div>
  );
};
