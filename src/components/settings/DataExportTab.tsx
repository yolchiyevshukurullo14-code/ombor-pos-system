import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Database,
  Download,
  FileSpreadsheet,
  Package,
  ShieldAlert,
  ShoppingCart,
  Upload,
  Users,
} from 'lucide-react';
import { db } from '../../db/db';
import type { AppSettings, UserRole } from '../../types/models';
import { calcMarginPercent, formatDateTime } from '../../utils/formatters';
import {
  computeStockMap,
  exportFullBackupJson,
  restoreFullBackupJson,
} from '../../utils/ledger';
import { ROLE_LABELS } from '../../utils/rbac';
import { useToast } from '../Toast';

interface DataExportTabProps {
  settings?: AppSettings | null;
  role: UserRole;
  operatorName: string;
}

export const DataExportTab: React.FC<DataExportTabProps> = ({
  settings,
  role,
  operatorName,
}) => {
  const { showToast } = useToast();
  const [pendingRestoreJson, setPendingRestoreJson] = useState<string | null>(null);
  const [pendingRestoreName, setPendingRestoreName] = useState('');
  const [restoring, setRestoring] = useState(false);

  const exportProducts = async (format: 'xlsx' | 'csv') => {
    const products = await db.products.toArray();
    const movements = await db.stock_movements.toArray();
    const stockMap = computeStockMap(movements);

    const rows = products.map((p) => ({
      Nomi: p.name,
      'Shtrix-kod': p.barcode,
      Kategoriya: p.category,
      Birlik: p.unit,
      Qoldiq: stockMap.get(p.id) ?? 0,
      'Minimal chegara': p.min_stock_alert,
      'Kelish narxi': p.cost_price,
      'Sotish narxi': p.sell_price,
      'Ustama (%)': calcMarginPercent(p.cost_price, p.sell_price),
      Holati: p.is_active ? 'Faol' : 'Arxivlangan',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Mahsulotlar');
    XLSX.writeFile(wb, `SavdoFlow_Mahsulotlar.${format}`);
    showToast(`Mahsulotlar ro'yxati .${format.toUpperCase()} yuklab olindi`, 'success');
  };

  const exportSales = async (format: 'xlsx' | 'csv') => {
    const sales = await db.sales.orderBy('created_at').reverse().toArray();
    const rows = sales.map((s) => ({
      'Chek raqami': s.receipt_number,
      Sana: formatDateTime(s.created_at),
      Kassir: s.operator_name,
      "To'lov turi": s.payment_method,
      Mijoz: s.customer_name ?? '',
      'Chegirma (so\'m)': s.discount_total,
      "Jami summa (so'm)": s.total_amount,
      "To'langan": s.paid_amount,
      Nasiya: s.debt_amount,
      Holat: s.status,
      Mahsulotlar: s.items.map((i) => `${i.name} x${i.quantity}`).join('; '),
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Savdolar');
    XLSX.writeFile(wb, `SavdoFlow_Savdolar.${format}`);
    showToast(`Savdolar tarixi .${format.toUpperCase()} yuklab olindi`, 'success');
  };

  const exportEmployees = async (format: 'xlsx' | 'csv') => {
    const users = await db.users.toArray();
    const sales = await db.sales.toArray();

    const rows = users.map((u) => {
      const empSales = sales.filter(
        (s) => s.operator_name.toLowerCase() === u.full_name.toLowerCase()
      );
      const totalAmt = empSales.reduce((sum, s) => sum + s.total_amount, 0);
      return {
        'F.I.Sh': u.full_name,
        Login: u.username,
        Lavozim: ROLE_LABELS[u.role] ?? u.role,
        Telefon: u.phone ?? '',
        "Mas'ul bo'limi": u.department ?? '',
        'Maosh miqdori': u.salary_amount ?? 0,
        'Stavka turi': u.salary_type ?? 'OYLIK',
        Holati: u.status ?? (u.is_active ? 'ACTIVE' : 'INACTIVE'),
        'Sotuvlar soni': empSales.length,
        "Jami savdo (so'm)": totalAmt,
        'Oxirgi kirish': u.last_login_at ? formatDateTime(u.last_login_at) : '',
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ishchilar');
    XLSX.writeFile(wb, `SavdoFlow_Ishchilar.${format}`);
    showToast(`Ishchilar hisoboti .${format.toUpperCase()} yuklab olindi`, 'success');
  };

  const handleDownloadBackup = async () => {
    try {
      const json = await exportFullBackupJson(role, operatorName);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SavdoFlow_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('To‘liq JSON zaxira fayli yuklab olindi', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xatolik', 'error');
    }
  };

  const handleRestoreFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setPendingRestoreJson(text);
    setPendingRestoreName(file.name);
  };

  const confirmRestore = async () => {
    if (!pendingRestoreJson) return;
    setRestoring(true);
    try {
      await restoreFullBackupJson(pendingRestoreJson, role, operatorName);
      setPendingRestoreJson(null);
      showToast("Ma'lumotlar zaxiradan muvaffaqiyatli tiklandi!", 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Tiklashda xatolik', 'error');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <Package className="w-5 h-5 text-emerald-600" />
            <h3 className="font-bold text-slate-900">Mahsulotlar ro'yxati</h3>
          </div>
          <p className="text-xs text-slate-500">
            Barcha tovarlar, shtrix-kodlar, qoldiq va narxlarni yuklab olish.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void exportProducts('xlsx')}
              className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 flex items-center justify-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => void exportProducts('csv')}
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              .CSV
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-blue-600" />
            <h3 className="font-bold text-slate-900">Savdolar tarixi</h3>
          </div>
          <p className="text-xs text-slate-500">
            Cheklar, to'lov turlari, chegirmalar va mijozlar ro'yxati.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void exportSales('xlsx')}
              className="flex-1 min-h-[42px] rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 flex items-center justify-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => void exportSales('csv')}
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              .CSV
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-600" />
            <h3 className="font-bold text-slate-900">Ishchilar hisoboti</h3>
          </div>
          <p className="text-xs text-slate-500">
            Xodimlar, maosh/stavka, oxirgi kirish va sotuv natijalari.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void exportEmployees('xlsx')}
              className="flex-1 min-h-[42px] rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 flex items-center justify-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => void exportEmployees('csv')}
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              .CSV
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-emerald-600" />
            <h3 className="font-bold text-slate-900">To'liq ma'lumotlar bazasi (JSON Backup)</h3>
          </div>
          <p className="text-sm text-slate-600">
            Barcha jadvallarni (xodimlar, tovarlar, harakatlar, cheklar, vozvratlar, nasiyalar va
            smenalar) bitta JSON faylga saqlaydi.
          </p>
          <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3">
            Oxirgi zaxira:{' '}
            <span className="font-semibold">
              {settings?.last_backup_at ? formatDateTime(settings.last_backup_at) : 'Hali olinmagan'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleDownloadBackup()}
            className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            JSON zaxirani yuklab olish
          </button>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-600" />
            <h3 className="font-bold text-slate-900">Zaxiradan tiklash (Restore)</h3>
          </div>
          <p className="text-sm text-slate-600">
            Tanlangan JSON zaxira fayli orqali qurilmadagi barcha ma'lumotlarni tiklaydi.
          </p>
          <label className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-slate-50 text-slate-800 text-sm font-semibold hover:bg-slate-100 flex items-center justify-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            JSON faylni tanlash
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleRestoreFileSelect}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {pendingRestoreJson && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="font-bold text-lg text-rose-700">Tiklashni tasdiqlang</h3>
            <p className="text-sm text-slate-600">
              <span className="font-semibold">{pendingRestoreName}</span> faylidan ma'lumotlarni
              tiklamoqchimisiz?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPendingRestoreJson(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold"
              >
                Bekor qilish
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => void confirmRestore()}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700"
              >
                {restoring ? 'Tiklanmoqda...' : 'Ha, tiklash'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
