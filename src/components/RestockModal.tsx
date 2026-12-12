import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, SlidersHorizontal, X } from 'lucide-react';
import type { PermissionKey, Product, UserRole } from '../types/models';
import { formatNumber, formatUZS } from '../utils/formatters';
import { adjustProductStock, restockProduct } from '../utils/ledger';
import { useToast } from './Toast';

interface RestockModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
  currentStock: number;
  operatorName: string;
  operatorRole: UserRole;
  operatorPermissions?: PermissionKey[];
  initialMode?: 'IN' | 'ADJUSTMENT';
}

export const RestockModal: React.FC<RestockModalProps> = ({
  isOpen,
  onClose,
  product,
  currentStock,
  operatorName,
  operatorRole,
  operatorPermissions,
  initialMode = 'IN',
}) => {
  const { showToast } = useToast();
  const [mode, setMode] = useState<'IN' | 'ADJUSTMENT'>(initialMode);
  const [qty, setQty] = useState('10');
  const [targetStock, setTargetStock] = useState('0');
  const [costPrice, setCostPrice] = useState('0');
  const [sellPrice, setSellPrice] = useState('0');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen || !product) return;
    setMode(initialMode);
    setQty('');
    setTargetStock(String(currentStock));
    setCostPrice(String(product.cost_price));
    setSellPrice(String(product.sell_price));
    setNote('');
  }, [isOpen, product, currentStock, initialMode]);

  if (!isOpen || !product) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === 'IN') {
        await restockProduct({
          productId: product.id,
          quantity: Number(qty) || 0,
          newCostPrice: Number(costPrice) || 0,
          newSellPrice: Number(sellPrice) || 0,
          note: note || 'Omborga kirim',
          operator_name: operatorName,
          operator_role: operatorRole,
          operator_permissions: operatorPermissions,
        });
        showToast(`${product.name} omborga kirim qilindi`, 'success');
      } else {
        await adjustProductStock({
          productId: product.id,
          targetStock: Number(targetStock) || 0,
          note,
          operator_name: operatorName,
          operator_role: operatorRole,
          operator_permissions: operatorPermissions,
        });
        showToast(`${product.name} qoldig'i to'g'irlandi`, 'success');
      }
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xatolik yuz berdi', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
          <div className="min-w-0">
            <h3 className="font-semibold truncate">{product.name}</h3>
            <p className="text-xs text-slate-300">
              Joriy qoldiq: {formatNumber(currentStock)} {product.unit}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode('IN')}
              className={`min-h-[40px] rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5 transition ${
                mode === 'IN' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              <ArrowDownToLine className="w-4 h-4" />
              Kirim qilish
            </button>
            <button
              type="button"
              onClick={() => setMode('ADJUSTMENT')}
              className={`min-h-[40px] rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5 transition ${
                mode === 'ADJUSTMENT' ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              To'g'irlash
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'IN' ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Kirim miqdori ({product.unit}) *
                  </label>
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    required
                    autoFocus
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    placeholder="Masalan: 24"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Kelish narxi (so'm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={costPrice}
                      onChange={(e) => setCostPrice(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Sotish narxi (so'm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={sellPrice}
                      onChange={(e) => setSellPrice(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                {Number(qty) > 0 && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700 flex justify-between">
                    <span>Kirim summasi (kelish):</span>
                    <span className="font-bold">
                      {formatUZS(Math.round((Number(qty) || 0) * (Number(costPrice) || 0)))}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Haqiqiy yangi qoldiq ({product.unit}) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  autoFocus
                  value={targetStock}
                  onChange={(e) => setTargetStock(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-amber-500 focus:outline-none"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Farq jurnalga ADJUSTMENT yozuvi sifatida tushadi.
                </p>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {mode === 'ADJUSTMENT' ? 'Sabab / Izoh *' : 'Izoh (ixtiyoriy)'}
              </label>
              <input
                type="text"
                required={mode === 'ADJUSTMENT'}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  mode === 'ADJUSTMENT' ? 'Masalan: Inventarizatsiya natijasi' : "Ta'minotchi / partiya"
                }
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex gap-2 pt-2">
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
                {submitting ? 'Saqlanmoqda...' : 'Tasdiqlash'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
