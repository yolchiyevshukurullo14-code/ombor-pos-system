import React, { useMemo, useState } from 'react';
import { BarChart3, CreditCard, PackageCheck, RotateCcw, TrendingUp, Wallet } from 'lucide-react';
import type { ReturnRecord, Sale } from '../types/models';
import { formatNumber, formatUZS, roundMoney } from '../utils/formatters';

type AnalyticsPeriod = 'day' | 'week' | 'month' | 'year';

interface SalesAnalyticsPanelProps {
  sales: Sale[];
  returns: ReturnRecord[];
  showFinancials: boolean;
}

const WEEKDAYS_UZ = ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'];
const MONTHS_UZ = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyun', 'Iyul', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const SalesAnalyticsPanel: React.FC<SalesAnalyticsPanelProps> = ({
  sales,
  returns,
  showFinancials,
}) => {
  const [period, setPeriod] = useState<AnalyticsPeriod>('week');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const analytics = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const saleLookup = new Map(sales.map((s) => [s.id, s]));

    let rangeStart: Date;
    if (period === 'day') {
      rangeStart = startOfToday;
    } else if (period === 'week') {
      rangeStart = new Date(startOfToday);
      rangeStart.setDate(startOfToday.getDate() - 6);
    } else if (period === 'month') {
      rangeStart = new Date(startOfToday);
      rangeStart.setDate(startOfToday.getDate() - 29);
    } else {
      rangeStart = new Date(now.getFullYear(), 0, 1);
    }

    const filteredSales = sales.filter((s) => new Date(s.created_at) >= rangeStart);
    const filteredReturns = returns.filter((r) => new Date(r.created_at) >= rangeStart);

    // Buckets
    type Bucket = {
      key: string;
      label: string;
      fullLabel: string;
      gross: number;
      returnsTotal: number;
      net: number;
      count: number;
    };

    const buckets: Bucket[] = [];
    const bucketMap = new Map<string, Bucket>();

    if (period === 'day') {
      for (let h = 0; h < 24; h += 2) {
        const key = String(h);
        const b: Bucket = {
          key,
          label: `${String(h).padStart(2, '0')}`,
          fullLabel: `${String(h).padStart(2, '0')}:00 — ${String(h + 1).padStart(2, '0')}:59`,
          gross: 0,
          returnsTotal: 0,
          net: 0,
          count: 0,
        };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    } else if (period === 'week') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(startOfToday);
        d.setDate(startOfToday.getDate() - i);
        const key = toLocalDateKey(d);
        const b: Bucket = {
          key,
          label: WEEKDAYS_UZ[d.getDay()],
          fullLabel: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} (${WEEKDAYS_UZ[d.getDay()]})`,
          gross: 0,
          returnsTotal: 0,
          net: 0,
          count: 0,
        };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    } else if (period === 'month') {
      for (let i = 29; i >= 0; i--) {
        const d = new Date(startOfToday);
        d.setDate(startOfToday.getDate() - i);
        const key = toLocalDateKey(d);
        const b: Bucket = {
          key,
          label: String(d.getDate()),
          fullLabel: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`,
          gross: 0,
          returnsTotal: 0,
          net: 0,
          count: 0,
        };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    } else {
      for (let m = 0; m < 12; m++) {
        const key = String(m);
        const b: Bucket = {
          key,
          label: MONTHS_UZ[m],
          fullLabel: `${MONTHS_UZ[m]} ${now.getFullYear()}`,
          gross: 0,
          returnsTotal: 0,
          net: 0,
          count: 0,
        };
        buckets.push(b);
        bucketMap.set(key, b);
      }
    }

    const getKey = (iso: string): string => {
      const d = new Date(iso);
      if (period === 'day') return String(Math.floor(d.getHours() / 2) * 2);
      if (period === 'year') return String(d.getMonth());
      return toLocalDateKey(d);
    };

    let cashTotal = 0;
    let cardTotal = 0;
    let nasiyaTotal = 0;
    let grossTotal = 0;
    let grossCost = 0;
    const productStats = new Map<string, { name: string; qty: number; revenue: number }>();

    for (const s of filteredSales) {
      grossTotal += s.total_amount;
      const b = bucketMap.get(getKey(s.created_at));
      if (b) {
        b.gross += s.total_amount;
        b.count += 1;
      }

      if (s.payment_method === 'NAQD') {
        cashTotal += s.total_amount;
      } else if (s.payment_method === 'KARTA') {
        cardTotal += s.total_amount;
      } else if (s.payment_method === 'NASIYA') {
        cashTotal += s.paid_amount;
        nasiyaTotal += s.debt_amount;
      }

      for (const item of s.items) {
        grossCost += roundMoney(item.cost_price * item.quantity);
        const prev = productStats.get(item.product_id) ?? {
          name: item.name,
          qty: 0,
          revenue: 0,
        };
        prev.qty += item.quantity;
        prev.revenue += item.line_total;
        productStats.set(item.product_id, prev);
      }
    }

    let returnsTotal = 0;
    let returnedCost = 0;
    for (const r of filteredReturns) {
      returnsTotal += r.total_return_amount;
      const b = bucketMap.get(getKey(r.created_at));
      if (b) {
        b.returnsTotal += r.total_return_amount;
      }

      const origSale = r.original_sale_id ? saleLookup.get(r.original_sale_id) : undefined;
      for (const rItem of r.items) {
        const origItem = origSale?.items.find((i) => i.product_id === rItem.product_id);
        const unitCost = origItem?.cost_price ?? 0;
        returnedCost += roundMoney(unitCost * rItem.quantity);
      }
    }

    let maxBucketValue = 0;
    for (const b of buckets) {
      b.net = roundMoney(Math.max(0, b.gross - b.returnsTotal));
      if (b.net > maxBucketValue) maxBucketValue = b.net;
    }

    const netSales = roundMoney(grossTotal - returnsTotal);
    const netProfit = roundMoney(netSales - (grossCost - returnedCost));
    const avgCheck =
      filteredSales.length > 0 ? roundMoney(grossTotal / filteredSales.length) : 0;

    const paymentSum = Math.max(1, cashTotal + cardTotal + nasiyaTotal);
    const topProducts = [...productStats.values()]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    return {
      buckets,
      maxBucketValue,
      netSales,
      netProfit,
      returnsTotal: roundMoney(returnsTotal),
      salesCount: filteredSales.length,
      avgCheck,
      cashTotal: roundMoney(cashTotal),
      cardTotal: roundMoney(cardTotal),
      nasiyaTotal: roundMoney(nasiyaTotal),
      cashPct: Math.round((cashTotal / paymentSum) * 100),
      cardPct: Math.round((cardTotal / paymentSum) * 100),
      nasiyaPct: Math.round((nasiyaTotal / paymentSum) * 100),
      topProducts,
    };
  }, [sales, returns, period]);

  const periodTabs: Array<{ id: AnalyticsPeriod; label: string }> = [
    { id: 'day', label: 'Kun' },
    { id: 'week', label: 'Hafta' },
    { id: 'month', label: 'Oy' },
    { id: 'year', label: 'Yil' },
  ];

  const periodSubtitle: Record<AnalyticsPeriod, string> = {
    day: 'Bugungi soatlar kesimida (har 2 soatda)',
    week: 'Oxirgi 7 kunlik savdo dinamikasi',
    month: 'Oxirgi 30 kunlik savdo dinamikasi',
    year: `${new Date().getFullYear()}-yil oylar kesimida`,
  };

  return (
    <div className="sf-surface rounded-2xl overflow-hidden">
      {/* Header + Period Switcher */}
      <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-bold text-slate-900 text-base">Savdo statistikasi</h2>
            <p className="text-xs text-slate-500">{periodSubtitle[period]}</p>
          </div>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-0.5">
          {periodTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setPeriod(tab.id);
                setHoveredIdx(null);
              }}
              className={`min-h-[34px] px-3.5 rounded-lg text-xs font-bold transition ${
                period === tab.id
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        {/* Period KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase">
              <Wallet className="w-3.5 h-3.5 text-emerald-600" />
              Sof savdo
            </div>
            <div className="mt-1 text-base sm:text-lg font-extrabold text-slate-900 tabular-nums">
              {formatUZS(analytics.netSales)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {analytics.salesCount} ta chek
            </div>
          </div>

          {showFinancials ? (
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 uppercase">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                Sof foyda
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold text-emerald-900 tabular-nums">
                {formatUZS(analytics.netProfit)}
              </div>
              <div className="text-[11px] text-emerald-700/80 mt-0.5">
                Tannarx ayirilgan
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-blue-50/70 border border-blue-200/70 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-800 uppercase">
                <CreditCard className="w-3.5 h-3.5 text-blue-600" />
                O'rtacha chek
              </div>
              <div className="mt-1 text-base sm:text-lg font-extrabold text-blue-900 tabular-nums">
                {formatUZS(analytics.avgCheck)}
              </div>
              <div className="text-[11px] text-blue-700/80 mt-0.5">Bitta xarid</div>
            </div>
          )}

          <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase">
              <CreditCard className="w-3.5 h-3.5 text-blue-600" />
              O'rtacha chek
            </div>
            <div className="mt-1 text-base sm:text-lg font-extrabold text-slate-900 tabular-nums">
              {formatUZS(analytics.avgCheck)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Bitta savdo</div>
          </div>

          <div className="rounded-xl bg-rose-50/60 border border-rose-200/60 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 uppercase">
              <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
              Vozvrat
            </div>
            <div className="mt-1 text-base sm:text-lg font-extrabold text-rose-700 tabular-nums">
              {formatUZS(analytics.returnsTotal)}
            </div>
            <div className="text-[11px] text-rose-600/80 mt-0.5">Qaytarilgan summa</div>
          </div>
        </div>

        {/* Interactive Bar Chart */}
        <div className="rounded-xl border border-slate-200/80 bg-gradient-to-b from-slate-50/60 to-white p-4">
          <div className="flex items-center justify-between gap-2 mb-3 min-h-[24px]">
            <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Grafik (so'm)
            </span>
            {hoveredIdx !== null && analytics.buckets[hoveredIdx] && (
              <span className="text-xs font-semibold text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg tabular-nums">
                {analytics.buckets[hoveredIdx].fullLabel}:{' '}
                <span className="text-emerald-700 font-bold">
                  {formatUZS(analytics.buckets[hoveredIdx].net)}
                </span>{' '}
                ({analytics.buckets[hoveredIdx].count} ta chek)
              </span>
            )}
          </div>

          <div className="h-44 flex items-end gap-1 sm:gap-2 overflow-x-auto pb-1">
            {analytics.buckets.map((b, idx) => {
              const heightPct =
                analytics.maxBucketValue > 0
                  ? Math.max(b.net > 0 ? 6 : 2, (b.net / analytics.maxBucketValue) * 100)
                  : 2;
              const isHovered = hoveredIdx === idx;
              const showLabel = period !== 'month' || idx % 3 === 0 || idx === analytics.buckets.length - 1;

              return (
                <div
                  key={b.key}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setHoveredIdx(isHovered ? null : idx)}
                  className="flex-1 min-w-[14px] h-full flex flex-col justify-end items-center gap-1.5 cursor-pointer group"
                >
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full max-w-[38px] rounded-t-lg transition-all duration-300 ${
                        b.net > 0
                          ? isHovered
                            ? 'bg-gradient-to-t from-emerald-600 to-teal-400 shadow-[0_0_12px_rgba(16,185,129,0.4)]'
                            : 'bg-gradient-to-t from-emerald-500 to-emerald-400 group-hover:from-emerald-600 group-hover:to-teal-400'
                          : 'bg-slate-200/70'
                      }`}
                    />
                  </div>
                  <span
                    className={`text-[10px] font-semibold tabular-nums leading-none ${
                      isHovered ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {showLabel ? b.label : ''}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom row: Payment breakdown & Top products */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Payment Method Distribution */}
          <div className="rounded-xl border border-slate-200/80 p-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              To'lov turlari bo'yicha
            </h3>
            <div className="h-3 rounded-full bg-slate-100 overflow-hidden flex">
              {analytics.cashPct > 0 && (
                <div
                  style={{ width: `${analytics.cashPct}%` }}
                  className="bg-emerald-500 transition-all duration-300"
                />
              )}
              {analytics.cardPct > 0 && (
                <div
                  style={{ width: `${analytics.cardPct}%` }}
                  className="bg-blue-500 transition-all duration-300"
                />
              )}
              {analytics.nasiyaPct > 0 && (
                <div
                  style={{ width: `${analytics.nasiyaPct}%` }}
                  className="bg-amber-500 transition-all duration-300"
                />
              )}
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  Naqd ({analytics.cashPct}%)
                </span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatUZS(analytics.cashTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                  Karta ({analytics.cardPct}%)
                </span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatUZS(analytics.cardTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  Nasiya ({analytics.nasiyaPct}%)
                </span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatUZS(analytics.nasiyaTotal)}
                </span>
              </div>
            </div>
          </div>

          {/* Top 5 Products */}
          <div className="rounded-xl border border-slate-200/80 p-4 space-y-3">
            <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
              <PackageCheck className="w-3.5 h-3.5 text-emerald-600" />
              Eng ko'p sotilgan tovarlar
            </h3>
            {analytics.topProducts.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                Tanlangan davrda hali savdo ma'lumotlari yo'q.
              </div>
            ) : (
              <div className="space-y-2.5">
                {analytics.topProducts.map((item, i) => (
                  <div key={item.name} className="flex items-center justify-between gap-2 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-bold flex items-center justify-center shrink-0">
                        {i + 1}
                      </span>
                      <span className="truncate font-medium text-slate-800">{item.name}</span>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="text-xs text-slate-500 mr-2">
                        {formatNumber(item.qty)} ta
                      </span>
                      <span className="font-bold text-slate-900">{formatUZS(item.revenue)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
