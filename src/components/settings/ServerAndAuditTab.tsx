import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  PlugZap,
  RefreshCw,
  ShieldAlert,
  Unplug,
  X,
} from 'lucide-react';
import { db } from '../../db/db';
import {
  clearRuntimeServerConfig,
  getActiveServerConfig,
  isSupabaseReady,
  saveRuntimeServerConfig,
  testSupabaseConnection,
} from '../../lib/supabase';
import { enqueueAllExistingRecords, syncNow } from '../../services/syncEngine';
import type { AppSettings, AuditAction } from '../../types/models';
import { formatDateTime } from '../../utils/formatters';
import { useToast } from '../Toast';

interface ServerAndAuditTabProps {
  settings?: AppSettings | null;
  onServerConfigChanged?: () => void;
}

const ACTION_LABELS: Record<AuditAction, string> = {
  SYSTEM_INITIALIZED: 'Tizim ishga tushirildi',
  USER_CHANGED: "Xodim o'zgarishi",
  PROFILE_UPDATED: 'Profil yangilandi',
  PRICE_CHANGE: "Narx o'zgarishi",
  BULK_IMPORT: 'Ommaviy import',
  RETURN_CREATED: 'Vozvrat',
  SHIFT_CLOSED: 'Smena yopildi',
  ROLE_SWITCH: 'Rol almashinuvi',
  UNAUTHORIZED_ACCESS: 'Ruxsatsiz urinish',
  STOCK_ADJUSTMENT: "Qoldiq to'g'irlash",
};

export const ServerAndAuditTab: React.FC<ServerAndAuditTabProps> = ({
  settings,
  onServerConfigChanged,
}) => {
  const { showToast } = useToast();

  const auditLogs =
    useLiveQuery(() => db.audit_logs.orderBy('created_at').reverse().toArray(), []) ?? [];
  const syncQueue = useLiveQuery(() => db.sync_queue.toArray(), []) ?? [];

  const activeCfg = getActiveServerConfig();
  const [serverUrl, setServerUrl] = useState(activeCfg.url);
  const [serverKey, setServerKey] = useState(activeCfg.anonKey);
  const [testingServer, setTestingServer] = useState(false);
  const [serverTestResult, setServerTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [cloudGuideOpen, setCloudGuideOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [auditSearch, setAuditSearch] = useState('');

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (actionFilter !== 'ALL' && log.action !== actionFilter) return false;
      if (!q) return true;
      return (
        (log.details ?? '').toLowerCase().includes(q) ||
        (log.operator_name ?? '').toLowerCase().includes(q) ||
        (ACTION_LABELS[log.action] ?? log.action).toLowerCase().includes(q)
      );
    });
  }, [auditLogs, actionFilter, auditSearch]);

  const handleTestAndSaveServer = async (saveAfterTest: boolean) => {
    setTestingServer(true);
    setServerTestResult(null);
    try {
      const result = await testSupabaseConnection(serverUrl, serverKey);
      setServerTestResult(result);
      if (result.ok && saveAfterTest) {
        saveRuntimeServerConfig(serverUrl, serverKey);
        const queued = await enqueueAllExistingRecords();
        const syncRes = await syncNow();
        onServerConfigChanged?.();
        if (syncRes.error) {
          showToast(`Server saqlandi, lekin sinxronlash xatosi: ${syncRes.error}`, 'warning');
        } else {
          showToast(
            `Server ulandi! (${queued} ta yozuv navbatga olindi, ${syncRes.pushed} ta yuborildi)`,
            'success'
          );
        }
      } else if (!result.ok) {
        showToast(result.message, 'error');
      } else {
        showToast(result.message, 'success');
      }
    } finally {
      setTestingServer(false);
    }
  };

  const handleDisconnectServer = () => {
    clearRuntimeServerConfig();
    setServerUrl('');
    setServerKey('');
    setServerTestResult(null);
    onServerConfigChanged?.();
    showToast('Server ulanishi uzildi', 'info');
  };

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await enqueueAllExistingRecords();
      const res = await syncNow();
      if (res.error) {
        showToast(res.error, 'error');
      } else {
        showToast(
          `Sinxronlash tugadi: ${res.pushed} ta yuborildi, ${res.pulled} ta olindi`,
          'success'
        );
      }
    } finally {
      setSyncing(false);
    }
  };

  const cloudConnected = isSupabaseReady();

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {cloudConnected ? (
              <Cloud className="w-6 h-6 text-emerald-600" />
            ) : (
              <CloudOff className="w-6 h-6 text-amber-600" />
            )}
            <div>
              <h2 className="font-bold text-slate-900">PostgreSQL Serverga Ulash (Supabase)</h2>
              <p className="text-xs text-slate-500">
                {cloudConnected
                  ? `Ulangan (${activeCfg.source === 'env' ? '.env orqali' : 'Sozlamadan'}) · Navbatda: ${syncQueue.length} ta · Oxirgi sinxronlash: ${
                      settings?.last_sync_at ? formatDateTime(settings.last_sync_at) : "Hali yo'q"
                    }`
                  : 'Lokal baza (Bulut serveri ulanmagan)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCloudGuideOpen(true)}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              SQL yo'riqnomasi
            </button>
            {cloudConnected && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleManualSync()}
                className="min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Sinxronlanmoqda...' : 'Hozir sinxronlash'}
              </button>
            )}
          </div>
        </div>

        {activeCfg.source !== 'env' && (
          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Supabase Project URL
                </label>
                <input
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://xxxxx.supabase.co"
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Supabase Anon Key
                </label>
                <input
                  type="password"
                  value={serverKey}
                  onChange={(e) => setServerKey(e.target.value)}
                  placeholder="eyJhbGciOiJIUzI1NiIs..."
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {serverTestResult && (
              <div
                className={`rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-2 ${
                  serverTestResult.ok
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border border-rose-200 text-rose-800'
                }`}
              >
                {serverTestResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                )}
                <span>{serverTestResult.message}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={testingServer || !serverUrl.trim() || !serverKey.trim()}
                onClick={() => void handleTestAndSaveServer(false)}
                className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45"
              >
                Ulanishni tekshirish
              </button>
              <button
                type="button"
                disabled={testingServer || !serverUrl.trim() || !serverKey.trim()}
                onClick={() => void handleTestAndSaveServer(true)}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                <PlugZap className="w-4 h-4" />
                {testingServer ? 'Tekshirilmoqda...' : 'Serverga ulash va sinxronlash'}
              </button>
              {activeCfg.source === 'runtime' && (
                <button
                  type="button"
                  onClick={handleDisconnectServer}
                  className="min-h-[42px] px-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 flex items-center justify-center gap-1.5 ml-auto"
                >
                  <Unplug className="w-4 h-4" />
                  Serverdan uzish
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-3 flex flex-wrap gap-2.5">
          <input
            type="text"
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Audit jurnali bo'yicha qidirish..."
            className="flex-1 min-w-[200px] min-h-[42px] rounded-xl border border-slate-300 px-3 text-base"
          />
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="ALL">Barcha harakatlar</option>
            {(Object.keys(ACTION_LABELS) as AuditAction[]).map((k) => (
              <option key={k} value={k}>
                {ACTION_LABELS[k]}
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm divide-y divide-slate-100">
          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Audit yozuvlari topilmadi.</div>
          ) : (
            filteredLogs.slice(0, 80).map((log) => (
              <div key={log.id} className="p-4 flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        log.action === 'UNAUTHORIZED_ACCESS'
                          ? 'bg-rose-100 text-rose-800'
                          : log.action === 'PRICE_CHANGE'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      {ACTION_LABELS[log.action] ?? log.action}
                    </span>
                    <span className="text-xs text-slate-500">
                      {log.operator_name} ({log.operator_role})
                    </span>
                  </div>
                  <div className="text-sm text-slate-800">{log.details}</div>
                </div>
                <div className="text-xs text-slate-400 shrink-0">
                  {formatDateTime(log.created_at)}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {cloudGuideOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
              <h3 className="font-semibold">PostgreSQL (Supabase) ulash yo'riqnomasi</h3>
              <button
                type="button"
                onClick={() => setCloudGuideOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-sm text-slate-700">
              <ol className="list-decimal list-inside space-y-2">
                <li>
                  Supabase loyihangizda <strong>SQL Editor</strong> bo'limiga{' '}
                  <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono text-xs">
                    supabase/schema.sql
                  </code>{' '}
                  faylini joylab ishga tushiring.
                </li>
                <li>
                  <strong>Project Settings -&gt; API</strong> bo'limidan{' '}
                  <strong>Project URL</strong> va <strong>anon public</strong> kalitini oling.
                </li>
                <li>
                  Yuqoridagi maydonlarga kiritib <strong>"Serverga ulash va sinxronlash"</strong>{' '}
                  tugmasini bosing.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setCloudGuideOpen(false)}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold"
              >
                Tushunarli
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
