import { db } from '../db/db';
import { getSupabaseClient, isSupabaseReady } from '../lib/supabase';
import type { SyncQueueItem } from '../types/models';
import { generateId } from '../utils/formatters';

const TABLE_PRIORITY: Record<string, number> = {
  stores: 1,
  users: 2,
  app_settings: 3,
  shifts: 4,
  products: 5,
  customers_debts: 6,
  sales: 7,
  returns: 8,
  stock_movements: 9,
  audit_logs: 10,
};

const TABLES_WITH_SYNCED_FLAG = new Set([
  'users',
  'products',
  'stock_movements',
  'sales',
  'returns',
  'customers_debts',
  'shifts',
]);

function stripClientFields(raw: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...raw };
  delete copy.synced;
  return copy;
}

export async function enqueueSync(
  table_name: string,
  record_id: string,
  operation: 'UPSERT' | 'DELETE',
  payload: unknown
): Promise<void> {
  const cleanPayload =
    payload && typeof payload === 'object'
      ? stripClientFields(payload as Record<string, unknown>)
      : payload;

  const item: SyncQueueItem = {
    id: generateId(),
    table_name,
    record_id,
    operation,
    payload: JSON.stringify(cleanPayload ?? {}),
    created_at: new Date().toISOString(),
    attempts: 0,
  };
  await db.sync_queue.add(item);
}

export async function enqueueAllExistingRecords(): Promise<number> {
  const tableOrder = [
    'stores',
    'users',
    'app_settings',
    'shifts',
    'products',
    'customers_debts',
    'sales',
    'returns',
    'stock_movements',
    'audit_logs',
  ];

  const existingQueue = await db.sync_queue.toArray();
  const queuedKeys = new Set(existingQueue.map((q) => `${q.table_name}:${q.record_id}`));
  let added = 0;

  for (const tableName of tableOrder) {
    const rows = (await db.table(tableName).toArray()) as Array<Record<string, unknown>>;
    for (const row of rows) {
      const id = String(row.id ?? '');
      if (!id) continue;
      if (queuedKeys.has(`${tableName}:${id}`)) continue;
      await enqueueSync(tableName, id, 'UPSERT', row);
      added++;
    }
  }
  return added;
}

let activeSyncPromise: Promise<SyncResult> | null = null;

export interface SyncResult {
  pushed: number;
  pulled: number;
  failed: number;
  error?: string;
}

export async function pushSyncQueue(): Promise<{
  pushed: number;
  failed: number;
  lastError?: string;
}> {
  const client = getSupabaseClient();
  if (!isSupabaseReady() || !client) {
    return { pushed: 0, failed: 0, lastError: 'Bulut serveri ulanmagan' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { pushed: 0, failed: 0, lastError: 'Internet aloqasi mavjud emas' };
  }

  const queueItems = await db.sync_queue.toArray();
  queueItems.sort((a, b) => {
    const timeCmp = a.created_at.localeCompare(b.created_at);
    if (timeCmp !== 0) return timeCmp;
    return (TABLE_PRIORITY[a.table_name] ?? 99) - (TABLE_PRIORITY[b.table_name] ?? 99);
  });

  let pushed = 0;
  let failed = 0;
  let lastError: string | undefined;

  for (const item of queueItems) {
    try {
      if (item.operation === 'DELETE') {
        const { error } = await client.from(item.table_name).delete().eq('id', item.record_id);
        if (error) throw new Error(error.message);
      } else {
        const parsed = stripClientFields(JSON.parse(item.payload) as Record<string, unknown>);
        const isImmutable =
          item.table_name === 'stock_movements' || item.table_name === 'audit_logs';
        const { error } = await client
          .from(item.table_name)
          .upsert(
            parsed,
            isImmutable
              ? { onConflict: 'id', ignoreDuplicates: true }
              : { onConflict: 'id' }
          );
        if (error) throw new Error(error.message);
      }

      await db.sync_queue.delete(item.id);
      if (TABLES_WITH_SYNCED_FLAG.has(item.table_name) && item.operation === 'UPSERT') {
        const tbl = db.table(item.table_name);
        const existing = await tbl.get(item.record_id);
        if (existing) {
          await tbl.update(item.record_id, { synced: true });
        }
      }
      pushed++;
    } catch (err) {
      failed++;
      lastError = err instanceof Error ? err.message : "Sinxronlashda noma'lum xatolik";
      await db.sync_queue.update(item.id, {
        attempts: item.attempts + 1,
        last_error: lastError,
      });
    }
  }

  return { pushed, failed, lastError };
}

export async function pullFromCloud(): Promise<{ pulled: number; error?: string }> {
  const client = getSupabaseClient();
  if (!isSupabaseReady() || !client) {
    return { pulled: 0 };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { pulled: 0 };
  }

  const pendingItems = await db.sync_queue.toArray();
  const pendingByTable = new Map<string, Set<string>>();
  for (const p of pendingItems) {
    const set = pendingByTable.get(p.table_name) ?? new Set<string>();
    set.add(p.record_id);
    pendingByTable.set(p.table_name, set);
  }

  const tableOrder = [
    'stores',
    'users',
    'app_settings',
    'shifts',
    'products',
    'customers_debts',
    'sales',
    'returns',
    'stock_movements',
    'audit_logs',
  ];

  let pulled = 0;

  for (const tableName of tableOrder) {
    const { data, error } = await client.from(tableName).select('*');
    if (error) {
      return { pulled, error: `${tableName}: ${error.message}` };
    }
    if (!data || data.length === 0) continue;

    const pendingIds = pendingByTable.get(tableName) ?? new Set<string>();
    const tbl = db.table(tableName);

    for (const remoteRow of data as Array<Record<string, unknown>>) {
      const id = String(remoteRow.id ?? '');
      if (!id || pendingIds.has(id)) continue;

      const localRow = (await tbl.get(id)) as Record<string, unknown> | undefined;
      const remoteUpdated = String(remoteRow.updated_at ?? remoteRow.created_at ?? '');
      const localUpdated = String(localRow?.updated_at ?? localRow?.created_at ?? '');

      if (!localRow || (remoteUpdated && (!localUpdated || remoteUpdated >= localUpdated))) {
        const recordToSave = TABLES_WITH_SYNCED_FLAG.has(tableName)
          ? { ...remoteRow, synced: true }
          : remoteRow;
        await tbl.put(recordToSave);
        pulled++;
      }
    }
  }

  const settings = await db.app_settings.get('default');
  if (settings) {
    await db.app_settings.update('default', { last_sync_at: new Date().toISOString() });
  }

  return { pulled };
}

export async function syncNow(): Promise<SyncResult> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    try {
      if (!isSupabaseReady() || !getSupabaseClient()) {
        return { pushed: 0, pulled: 0, failed: 0, error: 'Server ulanmagan' };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { pushed: 0, pulled: 0, failed: 0, error: 'Internet mavjud emas' };
      }

      const pushRes = await pushSyncQueue();
      const pullRes = await pullFromCloud();

      return {
        pushed: pushRes.pushed,
        pulled: pullRes.pulled,
        failed: pushRes.failed,
        error: pushRes.lastError ?? pullRes.error,
      };
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

export function triggerBackgroundSync(): void {
  if (!isSupabaseReady() || !getSupabaseClient()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  void pushSyncQueue().catch(() => {});
}
