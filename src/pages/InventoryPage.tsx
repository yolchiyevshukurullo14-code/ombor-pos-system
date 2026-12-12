import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowDownToLine,
  Download,
  Edit3,
  FileSpreadsheet,
  History,
  Package,
  Plus,
  ScanBarcode,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { db } from '../db/db';
import type { PermissionKey, Product, UserRole } from '../types/models';
import { calcMarginPercent, formatDateTime, formatNumber, formatUZS } from '../utils/formatters';
import { computeStockMap } from '../utils/ledger';
import {
  canAdjustStockOrRestock,
  canBulkImport,
  canEditPrices,
  canViewCostAndProfit,
} from '../utils/rbac';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { ProductFormModal } from '../components/ProductFormModal';
import { RestockModal } from '../components/RestockModal';
import { BulkImportModal } from '../components/BulkImportModal';
import { useToast } from '../components/Toast';

interface InventoryPageProps {
  role: UserRole;
  permissions?: PermissionKey[];
  operatorName: string;
  defaultMinStock?: number;
}

export const InventoryPage: React.FC<InventoryPageProps> = ({
  role,
  permissions,
  operatorName,
  defaultMinStock = 5,
}) => {
  const { showToast } = useToast();
  const isOwnerUser = canViewCostAndProfit(role, permissions);
  const allowEdit = canEditPrices(role);
  const allowRestock = canAdjustStockOrRestock(role, permissions);
  const allowBulk = canBulkImport(role);

  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), []) ?? [];
  const movements = useLiveQuery(() => db.stock_movements.toArray(), []) ?? [];

  const stockMap = useMemo(() => computeStockMap(movements), [movements]);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [prefilledBarcode, setPrefilledBarcode] = useState<string | undefined>(undefined);

  const [restockTarget, setRestockTarget] = useState<{
    product: Product;
    stock: number;
    mode: 'IN' | 'ADJUSTMENT';
  } | null>(null);
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  const activeProducts = useMemo(() => products.filter((p) => p.is_active), [products]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of activeProducts) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set).sort();
  }, [activeProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      const st = stockMap.get(p.id) ?? 0;
      if (onlyLowStock && st > p.min_stock_alert) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [activeProducts, categoryFilter, onlyLowStock, search, stockMap]);

  const productHistoryMovements = useMemo(() => {
    if (!historyProduct) return [];
    return movements
      .filter((m) => m.product_id === historyProduct.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [historyProduct, movements]);

  const handleExport = (format: 'xlsx' | 'csv') => {
    const rows = filteredProducts.map((p) => {
      const stock = stockMap.get(p.id) ?? 0;
      const base: Record<string, string | number> = {
        Nomi: p.name,
        'Shtrix-kod': p.barcode,
        Kategoriya: p.category,
        Birlik: p.unit,
        Qoldiq: stock,
        'Kam qolish chegarasi': p.min_stock_alert,
        'Sotish narxi': p.sell_price,
      };
      if (isOwnerUser) {
        base['Kelish narxi'] = p.cost_price;
        base['Ustama (%)'] = calcMarginPercent(p.cost_price, p.sell_price);
      }
      return base;
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ombor');
    XLSX.writeFile(wb, `SavdoFlow_Ombor.${format}`);
    showToast(`Ombor ro'yxati .${format.toUpperCase()} faylga eksport qilindi`, 'success');
  };

  const handleScanLookup = (code: string) => {
    const existing = activeProducts.find((p) => p.barcode === code);
    if (existing) {
      setSearch(code);
      if (allowRestock) {
        setRestockTarget({ product: existing, stock: stockMap.get(existing.id) ?? 0, mode: 'IN' });
      }
    } else if (allowEdit) {
      setEditingProduct(null);
      setPrefilledBarcode(code);
      setProductModalOpen(true);
    } else {
      setSearch(code);
      showToast(`Shtrix-kod topilmadi: ${code}`, 'warning');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Ombor</h1>
          <p className="text-sm text-slate-500">
            Jami {activeProducts.length} xil faol tovar · Qoldiqlar harakatlar jurnalidan hisoblanadi
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {allowBulk && (
            <button
              type="button"
              onClick={() => setBulkModalOpen(true)}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold flex items-center gap-2 hover:bg-slate-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              Excel Import
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold flex items-center gap-2 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" />
            Eksport
          </button>
          {allowEdit && (
            <button
              type="button"
              onClick={() => {
                setEditingProduct(null);
                setPrefilledBarcode(undefined);
                setProductModalOpen(true);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              + Yangi mahsulot
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 shadow-sm flex flex-wrap gap-2.5 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nomi yoki shtrix-kod bo'yicha qidirish..."
            className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-10 pr-3 text-base focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="min-h-[44px] px-3.5 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center gap-2 hover:bg-slate-800"
        >
          <ScanBarcode className="w-4 h-4 text-emerald-400" />
          Skaner
        </button>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium"
        >
          <option value="ALL">Barcha kategoriyalar</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setOnlyLowStock((v) => !v)}
          className={`min-h-[44px] px-3.5 rounded-xl border text-sm font-semibold flex items-center gap-1.5 transition ${
            onlyLowStock
              ? 'border-amber-500 bg-amber-50 text-amber-800'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          Kam qolganlar
        </button>
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Tovar</th>
                <th className="px-4 py-3">Kategoriya</th>
                <th className="px-4 py-3">Qoldiq</th>
                {isOwnerUser && <th className="px-4 py-3">Kelish narxi</th>}
                <th className="px-4 py-3">Sotish narxi</th>
                {isOwnerUser && <th className="px-4 py-3">Foyda %</th>}
                <th className="px-4 py-3 text-right">Amallar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Tovarlar topilmadi.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const stock = stockMap.get(p.id) ?? 0;
                  const isLow = stock <= p.min_stock_alert;
                  const margin = calcMarginPercent(p.cost_price, p.sell_price);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {p.barcode || 'Shtrix-kodsiz'}
                          {p.is_quick_item && (
                            <span className="ml-2 font-sans text-[11px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">
                              Tezkor
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{p.category}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${
                            stock <= 0
                              ? 'bg-rose-100 text-rose-800'
                              : isLow
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {formatNumber(stock)} {p.unit}
                        </span>
                      </td>
                      {isOwnerUser && (
                        <td className="px-4 py-3 text-slate-700 font-medium">
                          {formatUZS(p.cost_price)}
                        </td>
                      )}
                      <td className="px-4 py-3 font-bold text-slate-900">
                        {formatUZS(p.sell_price)}
                      </td>
                      {isOwnerUser && (
                        <td className="px-4 py-3 font-semibold text-emerald-700">{margin}%</td>
                      )}
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setHistoryProduct(p)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1"
                          title="Kirim-chiqim harakatlari tarixi"
                        >
                          <History className="w-3.5 h-3.5" />
                          Tarix
                        </button>
                        {allowRestock && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setRestockTarget({ product: p, stock, mode: 'IN' })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold hover:bg-emerald-100 inline-flex items-center gap-1"
                            >
                              <ArrowDownToLine className="w-3.5 h-3.5" />
                              + Kirim
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setRestockTarget({ product: p, stock, mode: 'ADJUSTMENT' })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold hover:bg-amber-100 inline-flex items-center gap-1"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              Tuzatish
                            </button>
                          </>
                        )}
                        {allowEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(p);
                              setPrefilledBarcode(undefined);
                              setProductModalOpen(true);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Tahrirlash
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden space-y-2.5">
        {filteredProducts.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-sm text-slate-500">
            <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            Tovarlar topilmadi.
          </div>
        ) : (
          filteredProducts.map((p) => {
            const stock = stockMap.get(p.id) ?? 0;
            const isLow = stock <= p.min_stock_alert;
            return (
              <div
                key={p.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      {p.category} · <span className="font-mono">{p.barcode || 'Kodsiz'}</span>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-bold ${
                      stock <= 0
                        ? 'bg-rose-100 text-rose-800'
                        : isLow
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {formatNumber(stock)} {p.unit}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-sm">
                  <div>
                    <span className="text-xs text-slate-500">Sotish: </span>
                    <span className="font-bold text-slate-900">{formatUZS(p.sell_price)}</span>
                  </div>
                  {isOwnerUser && (
                    <div className="text-xs text-slate-600">
                      Kelish: <span className="font-semibold">{formatUZS(p.cost_price)}</span> (
                      {calcMarginPercent(p.cost_price, p.sell_price)}%)
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setHistoryProduct(p)}
                    className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <History className="w-4 h-4" />
                    Tarix
                  </button>
                  {allowRestock && (
                    <>
                      <button
                        type="button"
                        onClick={() => setRestockTarget({ product: p, stock, mode: 'IN' })}
                        className="flex-1 min-h-[44px] rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <ArrowDownToLine className="w-4 h-4" />
                        + Kirim
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRestockTarget({ product: p, stock, mode: 'ADJUSTMENT' })
                        }
                        className="flex-1 min-h-[44px] rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <SlidersHorizontal className="w-4 h-4" />
                        Tuzatish
                      </button>
                    </>
                  )}
                  {allowEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProduct(p);
                        setPrefilledBarcode(undefined);
                        setProductModalOpen(true);
                      }}
                      className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Edit3 className="w-4 h-4" />
                      Tahrirlash
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleScanLookup}
        title="Ombordan qidirish / Kirim skaneri"
      />

      <ProductFormModal
        isOpen={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        editingProduct={editingProduct}
        prefilledBarcode={prefilledBarcode}
        defaultMinStock={defaultMinStock}
        operatorName={operatorName}
        operatorRole={role}
        existingCategories={categories}
      />

      <RestockModal
        isOpen={Boolean(restockTarget)}
        onClose={() => setRestockTarget(null)}
        product={restockTarget?.product ?? null}
        currentStock={restockTarget?.stock ?? 0}
        initialMode={restockTarget?.mode ?? 'IN'}
        operatorName={operatorName}
        operatorRole={role}
        operatorPermissions={permissions}
      />

      <BulkImportModal
        isOpen={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        operatorName={operatorName}
        operatorRole={role}
      />

      {historyProduct && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh]">
            <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
              <div className="min-w-0">
                <h3 className="font-semibold truncate">{historyProduct.name}</h3>
                <p className="text-xs text-slate-300">
                  Joriy qoldiq: {formatNumber(stockMap.get(historyProduct.id) ?? 0)}{' '}
                  {historyProduct.unit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryProduct(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto divide-y divide-slate-100">
              {productHistoryMovements.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-6">Harakatlar topilmadi.</p>
              ) : (
                productHistoryMovements.map((m) => (
                  <div key={m.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            m.type === 'IN' || m.type === 'RETURN_IN'
                              ? 'bg-emerald-100 text-emerald-800'
                              : m.type === 'OUT'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {m.type === 'IN'
                            ? 'Kirim'
                            : m.type === 'OUT'
                              ? 'Sotuv'
                              : m.type === 'RETURN_IN'
                                ? 'Vozvrat'
                                : 'Tuzatish'}
                        </span>
                        <span className="text-xs font-mono text-slate-500">{m.reference_id}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1">
                        {formatDateTime(m.created_at)} · {m.operator_name}
                      </div>
                      {m.note && <div className="text-xs text-slate-700 mt-0.5">{m.note}</div>}
                    </div>
                    <div
                      className={`font-bold text-sm shrink-0 tabular-nums ${
                        m.quantity >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {m.quantity >= 0 ? '+' : ''}
                      {formatNumber(m.quantity)} {historyProduct.unit}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
