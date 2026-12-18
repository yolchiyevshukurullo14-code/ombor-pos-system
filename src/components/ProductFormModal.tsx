import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Globe, Loader2, PackagePlus, ScanBarcode, Sparkles, X } from 'lucide-react';
import { isBarcodeLookupConfigured, lookupBarcodeOnline } from '../services/barcodeLookup';
import type { Product, UnitType, UserRole } from '../types/models';
import {
  calcMarginPercent,
  formatUZS,
  generateEAN13Barcode,
  normalizeBarcode,
} from '../utils/formatters';
import {
  archiveProduct,
  createProductWithOptionalStock,
  updateProductAndPrice,
} from '../utils/ledger';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { useToast } from './Toast';

interface ProductFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingProduct?: Product | null;
  prefilledBarcode?: string;
  defaultMinStock?: number;
  operatorName: string;
  operatorRole: UserRole;
  existingCategories: string[];
}

const UNITS: Array<{ value: UnitType; label: string }> = [
  { value: 'dona', label: 'dona' },
  { value: 'kg', label: 'kg' },
  { value: 'litr', label: 'litr' },
  { value: 'metr', label: 'metr' },
];

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  isOpen,
  onClose,
  editingProduct,
  prefilledBarcode,
  defaultMinStock = 5,
  operatorName,
  operatorRole,
  existingCategories,
}) => {
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [barcode, setBarcode] = useState('');
  const [category, setCategory] = useState('Oziq-ovqat');
  const [unit, setUnit] = useState<UnitType>('dona');
  const [costPrice, setCostPrice] = useState('0');
  const [sellPrice, setSellPrice] = useState('0');
  const [minStockAlert, setMinStockAlert] = useState('5');
  const [initialStock, setInitialStock] = useState('0');
  const [isQuickItem, setIsQuickItem] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupHint, setLookupHint] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const handleLookupBarcode = useCallback(
    async (rawCode: string, silentIfUnconfigured = false) => {
      const clean = normalizeBarcode(rawCode);
      if (clean.length < 4) return;
      if (!isBarcodeLookupConfigured()) {
        if (!silentIfUnconfigured) {
          setLookupHint(
            'Internet qidiruv uchun .env faylga VITE_FOOD_FACTS_API_URL manzilini kiriting.'
          );
        }
        return;
      }
      setLookingUp(true);
      setLookupHint(null);
      try {
        const info = await lookupBarcodeOnline(clean);
        if (info.found && info.name) {
          setName((prev) => (prev.trim() ? prev : info.name!));
          if (info.category) setCategory(info.category);
          if (info.unit) setUnit(info.unit);
          setLookupHint(`Topildi (${info.source}): ${info.name}`);
          showToast(`Mahsulot topildi: ${info.name}`, 'success');
        } else {
          setLookupHint("Internet bazasida topilmadi — nomini qo'lda kiriting.");
        }
      } catch {
        setLookupHint("Internetdan qidirib bo'lmadi.");
      } finally {
        setLookingUp(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (editingProduct) {
      setName(editingProduct.name);
      setBarcode(editingProduct.barcode);
      setCategory(editingProduct.category);
      setUnit(editingProduct.unit);
      setCostPrice(String(editingProduct.cost_price));
      setSellPrice(String(editingProduct.sell_price));
      setMinStockAlert(String(editingProduct.min_stock_alert));
      setInitialStock('0');
      setIsQuickItem(editingProduct.is_quick_item);
      setConfirmArchive(false);
      setLookupHint(null);
    } else {
      setName('');
      setBarcode(prefilledBarcode ?? '');
      setCategory(existingCategories[0] || 'Oziq-ovqat');
      setUnit('dona');
      setCostPrice('');
      setSellPrice('');
      setMinStockAlert(String(defaultMinStock));
      setInitialStock('0');
      setIsQuickItem(false);
      setLookupHint(null);
      if (prefilledBarcode) {
        void handleLookupBarcode(prefilledBarcode, true);
      }
    }
  }, [
    isOpen,
    editingProduct,
    prefilledBarcode,
    defaultMinStock,
    existingCategories,
    handleLookupBarcode,
  ]);

  if (!isOpen) return null;

  const numCost = Number(costPrice) || 0;
  const numSell = Number(sellPrice) || 0;
  const marginPct = calcMarginPercent(numCost, numSell);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editingProduct) {
        await updateProductAndPrice({
          productId: editingProduct.id,
          name,
          barcode: normalizeBarcode(barcode),
          category,
          unit,
          cost_price: numCost,
          sell_price: numSell,
          min_stock_alert: Number(minStockAlert) || 0,
          is_quick_item: isQuickItem,
          is_active: true,
          operator_name: operatorName,
          operator_role: operatorRole,
        });
        showToast('Tovar maʼlumotlari yangilandi', 'success');
      } else {
        await createProductWithOptionalStock({
          name,
          barcode: normalizeBarcode(barcode),
          category,
          unit,
          cost_price: numCost,
          sell_price: numSell,
          min_stock_alert: Number(minStockAlert) || 0,
          is_quick_item: isQuickItem,
          initial_stock: Number(initialStock) || 0,
          operator_name: operatorName,
          operator_role: operatorRole,
        });
        showToast("Yangi tovar omborga qo'shildi", 'success');
      }
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xatolik yuz berdi', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
        <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
          <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <PackagePlus className="w-5 h-5 text-emerald-400" />
              <h3 className="font-semibold">
                {editingProduct ? 'Tovarni tahrirlash' : "Yangi tovar qo'shish"}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Tovar nomi *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Masalan: Coca-Cola 1.5L"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Shtrix-kod
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Skanerlang yoki kiriting"
                  className="flex-1 min-w-[160px] min-h-[44px] rounded-xl border border-slate-300 px-3 text-base font-mono focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={lookingUp || barcode.trim().length < 4}
                  onClick={() => void handleLookupBarcode(barcode, false)}
                  className="min-h-[44px] px-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 hover:bg-emerald-100 disabled:opacity-45"
                  title="Shtrix-kod orqali internetdan mahsulot nomini topish"
                >
                  {lookingUp ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Globe className="w-4 h-4" />
                  )}
                  {lookingUp ? 'Qidirilmoqda...' : 'Internetdan'}
                </button>
                <button
                  type="button"
                  onClick={() => setBarcode(generateEAN13Barcode())}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100"
                  title="Ichki EAN-13 shtrix-kod yaratish"
                >
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  Kod yaratish
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-slate-900 text-white text-sm font-medium flex items-center gap-1.5 hover:bg-slate-800"
                >
                  <ScanBarcode className="w-4 h-4" />
                  Skaner
                </button>
              </div>
              {lookupHint && (
                <p className="mt-1.5 text-xs font-medium text-emerald-700">{lookupHint}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Kategoriya
                </label>
                <input
                  type="text"
                  list="savdoflow-categories"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Ichimliklar"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                />
                <datalist id="savdoflow-categories">
                  {existingCategories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  O'lchov birligi
                </label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as UnitType)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base bg-white focus:border-emerald-500 focus:outline-none"
                >
                  {UNITS.map((u) => (
                    <option key={u.value} value={u.value}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Kelish narxi (so'm) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  required
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Sotish narxi (so'm) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  required
                  value={sellPrice}
                  onChange={(e) => setSellPrice(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-center justify-between text-xs">
              <span className="text-emerald-800 font-medium">Birlik foyda va ustama:</span>
              <span className="font-bold text-emerald-900">
                {formatUZS(Math.round(numSell - numCost))} ({marginPct}%)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Kam qolish chegarasi
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={minStockAlert}
                  onChange={(e) => setMinStockAlert(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {!editingProduct && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Boshlang'ich qoldiq ({unit})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={initialStock}
                    onChange={(e) => setInitialStock(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}
            </div>

            <label className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={isQuickItem}
                onChange={(e) => setIsQuickItem(e.target.checked)}
                className="h-5 w-5 rounded accent-emerald-600"
              />
              <div>
                <div className="text-sm font-semibold text-slate-800">
                  Tezkor tugma (Kassa POS)
                </div>
                <div className="text-xs text-slate-500">
                  Kassa ekranida 1-bosishda qo'shish uchun ko'rsatiladi
                </div>
              </div>
            </label>

            <div className="flex flex-wrap gap-2 pt-2">
              {editingProduct && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    if (!confirmArchive) {
                      setConfirmArchive(true);
                      return;
                    }
                    setSubmitting(true);
                    try {
                      await archiveProduct({
                        productId: editingProduct.id,
                        operatorName,
                        operatorRole,
                      });
                      showToast('Tovar arxivlandi', 'info');
                      onClose();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Xatolik', 'error');
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-sm font-semibold flex items-center justify-center gap-1.5 ${
                    confirmArchive
                      ? 'border-rose-600 bg-rose-600 text-white'
                      : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  }`}
                >
                  <Archive className="w-4 h-4" />
                  {confirmArchive ? 'Tasdiqlash?' : 'Arxivlash'}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Bekor qilish
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? 'Saqlanmoqda...' : 'Saqlash'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          setBarcode(code);
          void handleLookupBarcode(code, false);
        }}
        title="Tovar shtrix-kodini skanerlash"
      />
    </>
  );
};
