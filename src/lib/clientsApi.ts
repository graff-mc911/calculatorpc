import { supabase } from './supabase';

export class ClientsTrashNotReadyError extends Error {
  constructor() {
    super('Кошик для клієнтів з’явиться після оновлення бази');
    this.name = 'ClientsTrashNotReadyError';
  }
}

/** Move a client to the trash. Objects and invoices of the client stay untouched. */
export async function trashClient(id: string): Promise<void> {
  const { error } = await supabase
    .from('clients')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id);
  if (error) {
    if (error.code === 'PGRST204' || error.code === '42703') throw new ClientsTrashNotReadyError();
    throw error;
  }
}

/** Hide trashed clients (works before and after the archive migration). */
export function withoutTrashed<T extends { deleted_at?: string | null }>(rows: T[]): T[] {
  return rows.filter((r) => !r.deleted_at);
}
