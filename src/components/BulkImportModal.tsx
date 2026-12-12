import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import type { UnitType, UserRole } from '../types/models';
import { normalizeBarcode } from '../utils/formatters';
import {
  type BulkImportRow,
  type DuplicateStrategy,
  runBulkImportChunked,
} from '../utils/ledger';
import { useToast } from './Toast';

interface BulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  operatorName: string;
  operatorRole: UserRole;
}

type TargetField =
  | 'name'
  | 'barcode'
  | 'category'
  | 'unit'
  | 'cost_price'
  | 'sell_price'
  | 'initial_stock'
  | 'min_stock_alert';

const FIELD_META: Array<{ key: TargetField; label: string; required?: boolean; aliases: string[] }> = [
  { key: 'name', label: 'Nomi', required: true, aliases: ['nomi', 'name', 'tovar', 'mahsulot'] },
  { key: 'barcode', label: 'Shtrix-kod', aliases: ['shtrix-kod', 'shtrix', 'barcode', 'kod'] },
  { key: 'category', label: 'Kategoriya', aliases: ['kategoriya', 'category', 'tur'] },
  { key: 'unit', label: 'Birlik', aliases: ['birlik', 'unit', 'olchov'] },
  { key: 'cost_price', label: 'Kelish narxi', aliases: ['kelish narxi', 'kelish', 'cost', 'cost_price'] },
  { key: 'sell_price', label: 'Sotish narxi', aliases: ['sotish narxi', 'sotish', 'narx', 'sell', 'sell_price'] },
  { key: 'initial_stock', label: "Boshlang'ich qoldiq", aliases: ["boshlang'ich qoldiq", 'qoldiq', 'soni', 'stock', 'miqdor'] },
  { key: 'min_stock_alert', label: 'Kam qolish chegarasi', aliases: ['kam qolish chegarasi', 'chegara', 'min_stock', 'min'] },
];

function parseUnit(raw: unknown): UnitType {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'kg' || s === 'kilogramm') return 'kg';
  if (s === 'litr' || s === 'l') return 'litr';
  if (s === 'metr' || s === 'm') return 'metr';
  return 'dona';
}

function parseNum(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw ?? '').replace(/\s+/g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export const BulkImportModal: React.FC<BulkImportModalProps> = ({
  isOpen,
  onClose,
  operatorName,
  operatorRole,
}) => {
  const { showToast } = useToast();
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, string>>>([]);
  const [mapping, setMapping] = useState<Record<TargetField, string>>({
    name: '',
    barcode: '',
    category: '',
    unit: '',
    cost_price: '',
    sell_price: '',
    initial_stock: '',
    min_stock_alert: '',
  });
  const [strategy, setStrategy] = useState<DuplicateStrategy>('UPDATE_AND_RESTOCK');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [fileName, setFileName] = useState('');

  const downloadTemplate = (format: 'xlsx' | 'csv') => {
    const sample = [
      {
        Nomi: 'Pepsi 1.5L',
        'Shtrix-kod': '4780009900011',
        Kategoriya: 'Ichimliklar',
        Birlik: 'dona',
        'Kelish narxi': 9500,
        'Sotish narxi': 13000,
        "Boshlang'ich qoldiq": 24,
        'Kam qolish chegarasi': 10,
      },
      {
        Nomi: 'Guruch Lazer 1kg',
        'Shtrix-kod': '4780009900028',
        Kategoriya: 'Oziq-ovqat',
        Birlik: 'kg',
        'Kelish narxi': 19000,
        'Sotish narxi': 24000,
        "Boshlang'ich qoldiq": 50,
        'Kam qolish chegarasi': 10,
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    // Force barcode column as text in Excel
    ws['B2'].t = 's';
    ws['B3'].t = 's';
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tovarlar');
    XLSX.writeFile(wb, `SavdoFlow_namuna.${format}`);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setProgress(null);

    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array', raw: false });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) throw new Error("Jadval bo'sh");
      const ws = wb.Sheets[firstSheet];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        raw: false,
        defval: '',
      });

      if (matrix.length < 2) {
        throw new Error("Faylda sarlavha va ma'lumot qatorlari topilmadi");
      }

      const headerRow = (matrix[0] ?? []).map((h, idx) => {
        const s = String(h ?? '').trim();
        return s || `Ustun_${idx + 1}`;
      });

      const parsedObjects: Array<Record<string, string>> = [];
      for (let r = 1; r < matrix.length; r++) {
        const rowArr = matrix[r] ?? [];
        const hasAny = rowArr.some((cell) => String(cell ?? '').trim() !== '');
        if (!hasAny) continue;
        const obj: Record<string, string> = {};
        headerRow.forEach((col, cIdx) => {
          obj[col] = String(rowArr[cIdx] ?? '').trim();
        });
        parsedObjects.push(obj);
      }

      setHeaders(headerRow);
      setRawRows(parsedObjects);

      const autoMap: Record<TargetField, string> = {
        name: '',
        barcode: '',
        category: '',
        unit: '',
        cost_price: '',
        sell_price: '',
        initial_stock: '',
        min_stock_alert: '',
      };

      for (const field of FIELD_META) {
        const match = headerRow.find((h) => {
          const lower = h.toLowerCase();
          return field.aliases.some((alias) => lower === alias || lower.includes(alias));
        });
        if (match) autoMap[field.key] = match;
      }
      setMapping(autoMap);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Faylni o'qishda xatolik", 'error');
    }
  };

  const mappedPreview = useMemo<BulkImportRow[]>(() => {
    if (!mapping.name || rawRows.length === 0) return [];
    return rawRows.map((row) => ({
      name: row[mapping.name] ?? '',
      barcode: mapping.barcode ? normalizeBarcode(row[mapping.barcode]) : '',
      category: mapping.category ? row[mapping.category] || 'Boshqa' : 'Boshqa',
      unit: mapping.unit ? parseUnit(row[mapping.unit]) : 'dona',
      cost_price: mapping.cost_price ? parseNum(row[mapping.cost_price]) : 0,
      sell_price: mapping.sell_price ? parseNum(row[mapping.sell_price]) : 0,
      initial_stock: mapping.initial_stock ? parseNum(row[mapping.initial_stock]) : 0,
      min_stock_alert: mapping.min_stock_alert ? parseNum(row[mapping.min_stock_alert]) : 5,
    }));
  }, [rawRows, mapping]);

  const handleImport = async () => {
    if (!mapping.name) {
      showToast('"Nomi" ustunini belgilang', 'error');
      return;
    }
    if (mappedPreview.length === 0) {
      showToast("Import qilinadigan qatorlar yo'q", 'error');
      return;
    }

    setImporting(true);
    setProgress({ done: 0, total: mappedPreview.length });
    try {
      const result = await runBulkImportChunked({
        rows: mappedPreview,
        strategy,
        operatorName,
        operatorRole,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      showToast(
        `Import tugadi: ${result.created} ta qo'shildi, ${result.updated} ta yangilandi, ${result.skipped} ta o'tkazildi`,
        'success'
      );
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Importda xatolik', 'error');
    } finally {
      setImporting(false);
    }
  };

  if (!isOpen) return null;

  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
            <h3 className="font-semibold">Excel / CSV ommaviy import</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm text-slate-700">
              <div className="font-semibold">Namuna shablonni yuklab oling</div>
              <div className="text-xs text-slate-500">
                Ustunlar: Nomi, Shtrix-kod, Kategoriya, Birlik, Kelish narxi, Sotish narxi, Boshlang'ich qoldiq
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => downloadTemplate('xlsx')}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                .XLSX namuna
              </button>
              <button
                type="button"
                onClick={() => downloadTemplate('csv')}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                .CSV namuna
              </button>
            </div>
          </div>

          <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-white p-5 cursor-pointer hover:border-emerald-500 hover:bg-emerald-50/30 transition">
            <Upload className="w-7 h-7 text-emerald-600 mb-1.5" />
            <span className="text-sm font-semibold text-slate-800">
              {fileName ? `Tanlangan fayl: ${fileName}` : '.xlsx, .xls yoki .csv faylni tanlang'}
            </span>
            <span className="text-xs text-slate-500 mt-0.5">
              {rawRows.length > 0 ? `${rawRows.length} ta qator topildi` : "Fayldan ma'lumotlar avtomatik o'qiladi"}
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {headers.length > 0 && (
            <>
              <div>
                <h4 className="text-sm font-bold text-slate-800 mb-2">Ustunlarni moslashtirish</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {FIELD_META.map((f) => (
                    <div key={f.key}>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        {f.label} {f.required ? '*' : ''}
                      </label>
                      <select
                        value={mapping[f.key]}
                        onChange={(e) =>
                          setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                        }
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2 text-sm bg-white"
                      >
                        <option value="">— Tanlanmagan —</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-sm font-bold text-slate-800 mb-2">
                  Takroriy tovarlar (dublikatlar) bo'yicha strategiya
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      value: 'UPDATE_AND_RESTOCK' as DuplicateStrategy,
                      label: "Yangilash va qoldiq qo'shish",
                    },
                    { value: 'SKIP' as DuplicateStrategy, label: "O'tkazib yuborish" },
                    {
                      value: 'CREATE_NEW' as DuplicateStrategy,
                      label: "Yangi yozuv sifatida qo'shish",
                    },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setStrategy(opt.value)}
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold text-left transition ${
                        strategy === opt.value
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {mappedPreview.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                    Ko'rib chiqish (dastlabki {Math.min(5, mappedPreview.length)} ta qator)
                  </h4>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Nomi</th>
                          <th className="px-3 py-2">Shtrix-kod</th>
                          <th className="px-3 py-2">Birlik</th>
                          <th className="px-3 py-2">Kelish</th>
                          <th className="px-3 py-2">Sotish</th>
                          <th className="px-3 py-2">Qoldiq</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {mappedPreview.slice(0, 5).map((r, i) => (
                          <tr key={i}>
                            <td className="px-3 py-2 font-medium">{r.name}</td>
                            <td className="px-3 py-2 font-mono">{r.barcode || '—'}</td>
                            <td className="px-3 py-2">{r.unit}</td>
                            <td className="px-3 py-2">{r.cost_price}</td>
                            <td className="px-3 py-2">{r.sell_price}</td>
                            <td className="px-3 py-2">{r.initial_stock}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {progress && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-semibold text-slate-700">
                <span>Yuklanmoqda...</span>
                <span>
                  {progress.done} / {progress.total} ({pct}%)
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Yopish
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={importing || mappedPreview.length === 0}
            className="min-h-[44px] px-5 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {importing ? 'Import qilinmoqda...' : `Import qilish (${mappedPreview.length} ta)`}
          </button>
        </div>
      </div>
    </div>
  );
};
