import React, { useEffect, useState } from 'react';
import { AlertTriangle, Bell, Save, ShieldCheck } from 'lucide-react';
import type { AppSettings, UserRole } from '../../types/models';
import { updateStoreSettings } from '../../utils/ledger';
import { useToast } from '../Toast';

interface LowStockSettingsTabProps {
  settings?: AppSettings | null;
  operatorName: string;
  role: UserRole;
}

export const LowStockSettingsTab: React.FC<LowStockSettingsTabProps> = ({
  settings,
  operatorName,
  role,
}) => {
  const { showToast } = useToast();

  const [minStockAlert, setMinStockAlert] = useState(
    String(settings?.default_min_stock_alert ?? 5)
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    settings?.low_stock_notifications_enabled ?? true
  );
  const [allowZeroStockSale, setAllowZeroStockSale] = useState(
    settings?.allow_zero_stock_sale ?? false
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMinStockAlert(String(settings?.default_min_stock_alert ?? 5));
    setNotificationsEnabled(settings?.low_stock_notifications_enabled ?? true);
    setAllowZeroStockSale(settings?.allow_zero_stock_sale ?? false);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateStoreSettings({
        store_name: settings?.store_name ?? 'SavdoFlow',
        store_phone: settings?.store_phone ?? '',
        store_address: settings?.store_address ?? '',
        receipt_footer: settings?.receipt_footer ?? 'Xaridingiz uchun rahmat!',
        default_min_stock_alert: Number(minStockAlert) || 0,
        low_stock_notifications_enabled: notificationsEnabled,
        allow_zero_stock_sale: allowZeroStockSale,
        operatorName,
        operatorRole: role,
      });
      showToast('Ombor zaxira sozlamalari saqlandi', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Saqlashda xatolik', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm max-w-2xl space-y-5"
    >
      <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
        <AlertTriangle className="w-5 h-5 text-amber-600" />
        <div>
          <h2 className="font-bold text-slate-900">Ombor zaxira ogohlantirishi</h2>
          <p className="text-xs text-slate-500">
            Kam qolgan mahsulotlarni nazorat qilish va Kassa (POS) cheklovlari
          </p>
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">
          Umumiy minimal qoldiq chegarasi (dona / birlik)
        </label>
        <input
          type="number"
          min={0}
          step="any"
          value={minStockAlert}
          onChange={(e) => setMinStockAlert(e.target.value)}
          className="w-full sm:w-56 min-h-[44px] rounded-xl border border-slate-300 px-3 text-base font-bold focus:border-emerald-500 focus:outline-none"
        />
        <p className="mt-1 text-xs text-slate-500">
          Yangi mahsulot qo'shilganda standart chegara sifatida qo'llaniladi.
        </p>
      </div>

      <label className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 cursor-pointer">
        <div className="flex items-start gap-3">
          <Bell className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold text-slate-900">
              Tizim ichida bildirishnoma (Header qo'ng'iroqcha)
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Yuqori paneldagi qo'ng'iroqcha belgisida tugayotgan mahsulotlar sonini ko'rsatadi
            </div>
          </div>
        </div>
        <input
          type="checkbox"
          checked={notificationsEnabled}
          onChange={(e) => setNotificationsEnabled(e.target.checked)}
          className="h-5 w-5 rounded accent-emerald-600 shrink-0"
        />
      </label>

      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold text-slate-900">
              POS (Kassa) da qoldig'i tugagan (0 ta) mahsulotlarni sotish
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Kassir qoldig'i 0 bo'lgan mahsulotni chekka qo'sha olishi yoki bloklanishi
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => setAllowZeroStockSale(false)}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold transition ${
              !allowZeroStockSale
                ? 'border-rose-600 bg-rose-50 text-rose-800'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            Bloklash (Qoldiq yetarli bo'lishi shart)
          </button>
          <button
            type="button"
            onClick={() => setAllowZeroStockSale(true)}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold transition ${
              allowZeroStockSale
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            Ruxsat berish (Minusga sotish mumkin)
          </button>
        </div>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="min-h-[46px] px-5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 inline-flex items-center justify-center gap-2 disabled:opacity-50"
      >
        <Save className="w-4 h-4" />
        {saving ? 'Saqlanmoqda...' : 'Saqlash'}
      </button>
    </form>
  );
};
