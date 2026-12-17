import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowDownToLine,
  Clock,
  CreditCard,
  Package,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { db } from '../db/db';
import type { AppSettings, PageRoute, Product, Sale, UserRole } from '../types/models';
import {
  formatDateTime,
  formatNumber,
  formatUZS,
  isTodayISO,
  roundMoney,
} from '../utils/formatters';
import { computeStockMap } from '../utils/ledger';
import { canViewCostAndProfit } from '../utils/rbac';
import { RestockModal } from '../components/RestockModal';
import { ReceiptModal } from '../components/ReceiptModal';
import { SalesAnalyticsPanel } from '../components/SalesAnalyticsPanel';

interface DashboardPageProps {
  role: UserRole;
  operatorName: string;
  settings: AppSettings;
  onNavigate: (page: PageRoute) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  role,
  operatorName,
  settings,
  onNavigate,
}) => {
  const showFinancials = canViewCostAndProfit(role);

  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const movements = useLiveQuery(() => db.stock_movements.toArray(), []) ?? [];
  const sales = useLiveQuery(() => db.sales.orderBy('created_at').reverse().toArray(), []) ?? [];
  const returns = useLiveQuery(() => db.returns.toArray(), []) ?? [];
  const debtors = useLiveQuery(() => db.customers_debts.toArray(), []) ?? [];
  const openShift = useLiveQuery(() => db.shifts.where('status').equals('OPEN').first(), []);

  const [restockTarget, setRestockTarget] = useState<{ product: Product; stock: number } | null>(
    null
  );
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);

  const stockMap = useMemo(() => computeStockMap(movements), [movements]);

  const metrics = useMemo(() => {
    const todaySales = sales.filter((s) => isTodayISO(s.created_at));
    const todayReturns = returns.filter((r) => isTodayISO(r.created_at));

    const grossSalesToday = todaySales.reduce((sum, s) => sum + s.total_amount, 0);
    const returnsTotalToday = todayReturns.reduce((sum, r) => sum + r.total_return_amount, 0);
    const netSalesToday = roundMoney(grossSalesToday - returnsTotalToday);

    // Profit calculation (OWNER only)
    const saleLookup = new Map(sales.map((s) => [s.id, s]));
    let grossCostToday = 0;
    for (const s of todaySales) {
      for (const item of s.items) {
        grossCostToday += roundMoney(item.cost_price * item.quantity);
      }
    }
    let returnedCostToday = 0;
    for (const r of todayReturns) {
      const origSale = r.original_sale_id ? saleLookup.get(r.original_sale_id) : undefined;
      for (const rItem of r.items) {
        const origItem = origSale?.items.find((i) => i.product_id === rItem.product_id);
        const unitCost = origItem?.cost_price ?? 0;
        returnedCostToday += roundMoney(unitCost * rItem.quantity);
      }
    }
    const netCostToday = roundMoney(grossCostToday - returnedCostToday);
    const netProfitToday = roundMoney(netSalesToday - netCostToday);

    let inventoryCostValue = 0;
    const lowStockList: Array<{ product: Product; stock: number }> = [];

    for (const p of products) {
      if (!p.is_active) continue;
      const st = stockMap.get(p.id) ?? 0;
      if (st > 0) {
        inventoryCostValue += roundMoney(st * p.cost_price);
      }
      if (st <= p.min_stock_alert) {
        lowStockList.push({ product: p, stock: st });
      }
    }

    lowStockList.sort((a, b) => a.stock - b.stock);

    const totalDebt = debtors.reduce((sum, d) => sum + Math.max(0, d.total_debt), 0);

    return {
      todaySalesCount: todaySales.length,
      netSalesToday,
      netProfitToday,
      inventoryCostValue: roundMoney(inventoryCostValue),
      totalDebt: roundMoney(totalDebt),
      lowStockList,
      recentTodaySales: todaySales.slice(0, 6),
    };
  }, [products, stockMap, sales, returns, debtors]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Boshqaruv paneli</h1>
          <p className="text-sm text-slate-500">
            Bugungi savdo, ombor holati va faol smena ko'rsatkichlari
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 shadow-sm"
          >
            <ShoppingCart className="w-4 h-4" />
            Kassaga o'tish
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      {showFinancials ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 sm:gap-4">
          <div className="sf-surface sf-surface-hover rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase tracking-wider">
              <span>Bugungi savdo</span>
              <span className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3 text-xl font-extrabold text-slate-900 tabular-nums tracking-tight">
              {formatUZS(metrics.netSalesToday)}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">
              {metrics.todaySalesCount} ta chek (vozvrat ayirilgan)
            </div>
          </div>

          <div className="sf-surface-hover rounded-2xl bg-gradient-to-br from-emerald-900 via-emerald-950 to-slate-950 text-white border border-emerald-800/70 p-4 sm:p-5 shadow-[0_12px_30px_-10px_rgba(6,78,59,0.55)]">
            <div className="flex items-center justify-between text-emerald-300 text-[11px] font-bold uppercase tracking-wider">
              <span>Sof foyda</span>
              <span className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3 text-xl font-extrabold tabular-nums tracking-tight">
              {formatUZS(metrics.netProfitToday)}
            </div>
            <div className="mt-1.5 text-xs text-emerald-300/80">Bugungi sotuv - tannarx</div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="sf-surface sf-surface-hover text-left rounded-2xl p-4 sm:p-5 hover:border-blue-300"
          >
            <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase tracking-wider">
              <span>Ombor qiymati</span>
              <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <Package className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3 text-xl font-extrabold text-slate-900 tabular-nums tracking-tight">
              {formatUZS(metrics.inventoryCostValue)}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">Kelish narxi bo'yicha</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('debts')}
            className="sf-surface sf-surface-hover text-left rounded-2xl p-4 sm:p-5 hover:border-amber-300"
          >
            <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase tracking-wider">
              <span>Umumiy nasiya</span>
              <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3 text-xl font-extrabold text-amber-700 tabular-nums tracking-tight">
              {formatUZS(metrics.totalDebt)}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">Mijozlar qarzdorligi</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('shift')}
            className="sf-surface sf-surface-hover text-left rounded-2xl p-4 sm:p-5 hover:border-emerald-300"
          >
            <div className="flex items-center justify-between text-slate-500 text-[11px] font-bold uppercase tracking-wider">
              <span>Faol smena</span>
              <span className={`w-8 h-8 rounded-xl flex items-center justify-center ${openShift ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
                <Clock className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3 text-lg font-extrabold text-slate-900 font-mono">
              {openShift ? openShift.shift_number : 'Yopiq'}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
              {openShift
                ? `Kassa: ${formatUZS(openShift.expected_cash)}`
                : "Smenani ochish uchun bosing"}
            </div>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
              <span>Bugungi savdo</span>
              <Wallet className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-xl font-bold text-slate-900">
              {formatUZS(metrics.netSalesToday)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Sof tushum</div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('returns')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 shadow-sm hover:border-blue-400 transition"
          >
            <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
              <span>Sotuvlar soni</span>
              <CreditCard className="w-4 h-4 text-blue-600" />
            </div>
            <div className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
              {metrics.todaySalesCount} ta
            </div>
            <div className="mt-1 text-xs text-slate-500">Bugungi cheklar</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 shadow-sm hover:border-amber-400 transition"
          >
            <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
              <span>Kam qolgan tovarlar</span>
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            </div>
            <div className="mt-2 text-xl font-bold text-amber-700 tabular-nums">
              {metrics.lowStockList.length} ta
            </div>
            <div className="mt-1 text-xs text-slate-500">Chegaradan kam</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('shift')}
            className="text-left rounded-2xl bg-white border border-slate-200 p-4 shadow-sm hover:border-emerald-400 transition"
          >
            <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
              <span>Faol smena</span>
              <Clock className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-lg font-bold text-slate-900">
              {openShift ? openShift.shift_number : 'Yopiq'}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {openShift ? `Ochilgan: ${openShift.opened_by}` : 'Smena ochilmagan'}
            </div>
          </button>
        </div>
      )}

      {/* Kun / Hafta / Oy / Yil Savdo Statistikasi */}
      <SalesAnalyticsPanel sales={sales} returns={returns} showFinancials={showFinancials} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Low Stock List */}
        <div className="sf-surface rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              <h2 className="font-bold text-slate-900">
                Kam qolgan tovarlar ({metrics.lowStockList.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Omborga o'tish
            </button>
          </div>

          {metrics.lowStockList.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Barcha tovarlar yetarli miqdorda mavjud.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {metrics.lowStockList.map(({ product, stock }) => (
                <div
                  key={product.id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 truncate">
                      {product.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      Qoldiq:{' '}
                      <span
                        className={`font-bold ${
                          stock <= 0 ? 'text-rose-600' : 'text-amber-600'
                        }`}
                      >
                        {formatNumber(stock)} {product.unit}
                      </span>{' '}
                      (Chegara: {formatNumber(product.min_stock_alert)})
                    </div>
                  </div>
                  {showFinancials && (
                    <button
                      type="button"
                      onClick={() => setRestockTarget({ product, stock })}
                      className="min-h-[40px] shrink-0 px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-emerald-100"
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                      Kirim qilish
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Today Sales */}
        <div className="sf-surface rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-bold text-slate-900">Bugungi oxirgi sotuvlar</h2>
            <button
              type="button"
              onClick={() => onNavigate('returns')}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Barchasi
            </button>
          </div>

          {metrics.recentTodaySales.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Bugun hali sotuv amalga oshirilmagan.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {metrics.recentTodaySales.map((sale) => (
                <button
                  key={sale.id}
                  type="button"
                  onClick={() => setSelectedSale(sale)}
                  className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 transition"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-800">
                        {sale.receipt_number}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          sale.payment_method === 'NAQD'
                            ? 'bg-emerald-100 text-emerald-800'
                            : sale.payment_method === 'KARTA'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {sale.payment_method}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {formatDateTime(sale.created_at)} · {sale.items.length} xil tovar
                      {sale.customer_name ? ` · ${sale.customer_name}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-sm text-slate-900 tabular-nums">
                      {formatUZS(sale.total_amount)}
                    </div>
                    {sale.status !== 'COMPLETED' && (
                      <div className="text-[11px] font-semibold text-rose-600">
                        {sale.status === 'FULL_RETURN' ? "To'liq qaytarilgan" : 'Qisman vozvrat'}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <RestockModal
        isOpen={Boolean(restockTarget)}
        onClose={() => setRestockTarget(null)}
        product={restockTarget?.product ?? null}
        currentStock={restockTarget?.stock ?? 0}
        operatorName={operatorName}
        operatorRole={role}
      />

      <ReceiptModal
        sale={selectedSale}
        settings={settings}
        onClose={() => setSelectedSale(null)}
      />
    </div>
  );
};
