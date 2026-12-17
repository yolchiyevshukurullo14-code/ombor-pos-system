import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import type { AppSettings, UserRole } from '../types/models';
import { canManageSettingsAndBackup } from '../utils/rbac';
import { DataExportTab } from '../components/settings/DataExportTab';
import { LowStockSettingsTab } from '../components/settings/LowStockSettingsTab';
import { ReceiptSettingsTab } from '../components/settings/ReceiptSettingsTab';
import { ServerAndAuditTab } from '../components/settings/ServerAndAuditTab';
import { TelegramSettingsTab } from '../components/settings/TelegramSettingsTab';

interface SettingsAuditPageProps {
  role: UserRole;
  operatorName: string;
  settings?: AppSettings | null;
  onServerConfigChanged?: () => void;
}

export const SettingsAuditPage: React.FC<SettingsAuditPageProps> = ({
  role,
  operatorName,
  settings,
  onServerConfigChanged,
}) => {
  const allowed = canManageSettingsAndBackup(role);
  const [tab, setTab] = useState<'RECEIPT' | 'STOCK' | 'TELEGRAM' | 'EXPORT' | 'SERVER'>('RECEIPT');

  if (!allowed) {
    return (
      <div className="rounded-2xl bg-white border border-rose-200 p-8 text-center max-w-md mx-auto mt-10 space-y-3 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="font-bold text-lg text-slate-900">Kirish cheklangan</h2>
        <p className="text-sm text-slate-600">
          Sozlamalar, chek dizayni, ma'lumotlar eksporti va server ulanishi faqat Admin uchun
          ochiq.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Sozlamalar</h1>
          <p className="text-sm text-slate-500">
            Chek dizayni, ombor zaxira ogohlantirishi, Telegram bot va ma'lumotlar eksporti
          </p>
        </div>

        <div className="flex flex-wrap rounded-xl bg-slate-200/80 p-1 gap-1">
          {[
            { id: 'RECEIPT' as const, label: 'Chek va Asosiy' },
            { id: 'STOCK' as const, label: 'Ombor zaxirasi' },
            { id: 'TELEGRAM' as const, label: 'Telegram Bot' },
            { id: 'EXPORT' as const, label: 'Eksport & Zaxira' },
            { id: 'SERVER' as const, label: 'Server & Audit' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition flex items-center justify-center ${
                tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'RECEIPT' && (
        <ReceiptSettingsTab settings={settings} operatorName={operatorName} role={role} />
      )}
      {tab === 'STOCK' && (
        <LowStockSettingsTab settings={settings} operatorName={operatorName} role={role} />
      )}
      {tab === 'TELEGRAM' && (
        <TelegramSettingsTab settings={settings} operatorName={operatorName} />
      )}
      {tab === 'EXPORT' && (
        <DataExportTab settings={settings} role={role} operatorName={operatorName} />
      )}
      {tab === 'SERVER' && (
        <ServerAndAuditTab
          settings={settings}
          onServerConfigChanged={onServerConfigChanged}
        />
      )}
    </div>
  );
};
