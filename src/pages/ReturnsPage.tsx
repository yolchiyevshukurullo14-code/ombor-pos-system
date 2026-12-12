import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Printer, RotateCcw, Search, X } from 'lucide-react';
import { db } from '../db/db';
import type {
  AppSettings,
  RefundMethod,
  ReturnReason,
  Sale,
  UserRole,
} from '../types/models';
import { formatDateTime, formatNumber, formatUZS, roundMoney } from '../utils/formatters';
import { createReturn } from '../utils/ledger';
import { ReceiptModal } from '../components/ReceiptModal';
import { useToast } from '../components/Toast';

interface ReturnsPageProps {
  role: UserRole;
  operatorName: string;
  settings: AppSettings;
}

const REASONS: ReturnReason[] = [
  'Xato urildi',
  'Mijoz qaytardi',
  'Yaroqsiz/Buzilgan',
  'Boshqa',
];

export const ReturnsPage: React.FC<ReturnsPageProps> = ({
  role,
  operatorName,
  settings,
}) => {
  const { showToast } = useToast();
  const sales = useLiveQuery(() => db.sales.orderBy('created_at').reverse().toArray(), []) ?? [];
  const returns = useLiveQuery(() => db.returns.orderBy('created_at').reverse().toArray(), []) ?? [];

  const [tab, setTab] = useState<'SALES' | 'RETURNS'>('SALES');
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'ALL' | 'NAQD' | 'KARTA' | 'NASIYA' | 'RETURNED'>('ALL');
  const [receiptModalSale, setReceiptModalSale] = useState<Sale | null>(null);

  const [returningSale, setReturningSale] = useState<Sale | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<ReturnReason>('Mijoz qaytardi');
  const [refundMethod, setRefundMethod] = useState<RefundMethod>('NAQD');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales
      .filter((s) => {
        if (methodFilter === 'NAQD' && s.payment_method !== 'NAQD') return false;
        if (methodFilter === 'KARTA' && s.payment_method !== 'KARTA') return false;
        if (methodFilter === 'NASIYA' && s.payment_method !== 'NASIYA') return false;
        if (methodFilter === 'RETURNED' && s.status === 'COMPLETED') return false;
        if (!q) return true;
        return (
          s.receipt_number.toLowerCase().includes(q) ||
          (s.customer_name?.toLowerCase().includes(q) ?? false) ||
          (s.customer_phone?.toLowerCase().includes(q) ?? false) ||
          s.items.some((i) => i.name.toLowerCase().includes(q))
        );
      })
      .slice(0, q || methodFilter !== 'ALL' ? 200 : 60);
  }, [sales, search, methodFilter]);

  const filteredReturns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return returns.slice(0, 60);
    return returns.filter(
      (r) =>
        r.return_number.toLowerCase().includes(q) ||
        r.original_receipt_number.toLowerCase().includes(q) ||
        r.items.some((i) => i.name.toLowerCase().includes(q))
    );
  }, [returns, search]);

  const openReturnModal = (sale: Sale) => {
    setReturningSale(sale);
    const init: Record<string, number> = {};
    for (const item of sale.items) {
      init[item.product_id] = 0;
    }
    setReturnQtys(init);
    setReason('Mijoz qaytardi');
    setRefundMethod(
      sale.payment_method === 'NASIYA' && sale.customer_id
        ? 'NASIYA_REDUCTION'
        : sale.payment_method === 'KARTA'
          ? 'KARTA'
          : 'NAQD'
    );
    setNote('');
  };

  const estimatedReturnTotal = useMemo(() => {
    if (!returningSale) return 0;
    let sum = 0;
    for (const item of returningSale.items) {
      const qty = returnQtys[item.product_id] ?? 0;
      if (qty > 0 && item.quantity > 0) {
        const effectivePrice = item.line_total / item.quantity;
        const remaining = item.quantity - item.returned_qty;
        const line =
          Math.abs(qty - remaining) < 1e-6 && item.returned_qty === 0
            ? item.line_total
            : roundMoney(qty * effectivePrice);
        sum += line;
      }
    }
    return roundMoney(sum);
  }, [returningSale, returnQtys]);

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returningSale) return;
    setSubmitting(true);
    try {
      const itemsToReturn = Object.entries(returnQtys)
        .filter(([, q]) => q > 0)
        .map(([product_id, quantity]) => ({ product_id, quantity }));

      const ret = await createReturn({
        saleId: returningSale.id,
        itemsToReturn,
        refundMethod,
        reason,
        note,
        operatorName,
        operatorRole: role,
      });
      showToast(`Vozvrat rasmiylashtirildi: ${ret.return_number}`, 'success');
      setReturningSale(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Vozvratda xatolik', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Sotuvlar & Vozvrat</h1>
          <p className="text-sm text-slate-500">
            Chek bo'yicha qidirish, qayta chop etish va mahsulot vozvratini rasmiylashtirish
          </p>
        </div>

        <div className="flex rounded-xl bg-slate-200/80 p-1">
          <button
            type="button"
            onClick={() => setTab('SALES')}
            className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold transition ${
              tab === 'SALES' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Cheklar ({sales.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('RETURNS')}
            className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold transition ${
              tab === 'RETURNS' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Vozvratlar ({returns.length})
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 p-3 shadow-sm flex flex-wrap gap-2.5 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Chek raqami (CHK-...), mijoz ismi yoki tovar nomi..."
            className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-10 pr-3 text-base focus:border-emerald-500 focus:outline-none"
          />
        </div>
        {tab === 'SALES' && (
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'ALL' as const, label: 'Barchasi' },
              { id: 'NAQD' as const, label: 'Naqd' },
              { id: 'KARTA' as const, label: 'Karta' },
              { id: 'NASIYA' as const, label: 'Nasiya' },
              { id: 'RETURNED' as const, label: 'Vozvratli' },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setMethodFilter(chip.id)}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold transition ${
                  methodFilter === chip.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === 'SALES' ? (
        <div className="space-y-2.5">
          {filteredSales.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
              Sotuv cheklari topilmadi.
            </div>
          ) : (
            filteredSales.map((s) => (
              <div
                key={s.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-slate-900">{s.receipt_number}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        s.payment_method === 'NAQD'
                          ? 'bg-emerald-100 text-emerald-800'
                          : s.payment_method === 'KARTA'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {s.payment_method}
                    </span>
                    {s.status !== 'COMPLETED' && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">
                        {s.status === 'FULL_RETURN' ? "To'liq vozvrat" : 'Qisman vozvrat'}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">
                    {formatDateTime(s.created_at)} · Kassir: {s.operator_name}
                    {s.customer_name ? ` · Mijoz: ${s.customer_name}` : ''}
                  </div>
                  <div className="text-xs text-slate-700 truncate">
                    {s.items
                      .map((i) => `${i.name} (${formatNumber(i.quantity)} ${i.unit})`)
                      .join(', ')}
                  </div>
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <div className="text-right mr-2">
                    <div className="font-extrabold text-base text-slate-900">
                      {formatUZS(s.total_amount)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReceiptModalSale(s)}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    Chek
                  </button>
                  {s.status !== 'FULL_RETURN' && (
                    <button
                      type="button"
                      onClick={() => openReturnModal(s)}
                      className="min-h-[42px] px-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-100 flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Vozvrat
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredReturns.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
              Vozvrat yozuvlari topilmadi.
            </div>
          ) : (
            filteredReturns.map((r) => (
              <div
                key={r.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-rose-700">{r.return_number}</span>
                    <span className="text-xs text-slate-500">
                      Asl chek: <span className="font-mono font-semibold">{r.original_receipt_number}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                      {r.refund_method === 'NASIYA_REDUCTION' ? 'Nasiya kamaytirildi' : r.refund_method}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {formatDateTime(r.created_at)} · Sabab: {r.reason} · {r.operator_name}
                  </div>
                  <div className="text-xs text-slate-700">
                    {r.items
                      .map((i) => `${i.name} (${formatNumber(i.quantity)} ${i.unit})`)
                      .join(', ')}
                  </div>
                </div>
                <div className="font-extrabold text-base text-rose-700">
                  -{formatUZS(r.total_return_amount)}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Return Modal */}
      {returningSale && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
              <div>
                <h3 className="font-semibold">Vozvrat rasmiylashtirish</h3>
                <p className="text-xs text-slate-300 font-mono">{returningSale.receipt_number}</p>
              </div>
              <button
                type="button"
                onClick={() => setReturningSale(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleReturnSubmit} className="p-4 overflow-y-auto space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-slate-500">
                  Qaytariladigan mahsulotlarni tanlang
                </div>
                {returningSale.items.map((item) => {
                  const maxReturnable = Math.max(0, item.quantity - item.returned_qty);
                  return (
                    <div
                      key={item.product_id}
                      className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 truncate">
                          {item.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          Sotilgan: {formatNumber(item.quantity)} · Qaytarilgan:{' '}
                          {formatNumber(item.returned_qty)} · Qolgan: {formatNumber(maxReturnable)}{' '}
                          {item.unit}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min={0}
                          max={maxReturnable}
                          step={item.unit === 'dona' ? '1' : '0.1'}
                          disabled={maxReturnable <= 0}
                          value={returnQtys[item.product_id] ?? 0}
                          onChange={(e) => {
                            const val = Math.min(
                              maxReturnable,
                              Math.max(0, Number(e.target.value) || 0)
                            );
                            setReturnQtys((prev) => ({ ...prev, [item.product_id]: val }));
                          }}
                          className="w-20 min-h-[40px] rounded-lg border border-slate-300 px-2 text-center text-sm font-bold"
                        />
                        {maxReturnable > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setReturnQtys((prev) => ({
                                ...prev,
                                [item.product_id]: maxReturnable,
                              }))
                            }
                            className="px-2.5 py-2 rounded-lg bg-slate-100 text-xs font-semibold hover:bg-slate-200"
                          >
                            Barchasi
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Qaytarish sababi
                  </label>
                  <select
                    value={reason}
                    onChange={(e) => setReason(e.target.value as ReturnReason)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Pulni qaytarish usuli
                  </label>
                  <select
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value as RefundMethod)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="NAQD">Naqd pul qaytarish</option>
                    <option value="KARTA">Kartaga qaytarish</option>
                    {returningSale.customer_id && (
                      <option value="NASIYA_REDUCTION">Nasiya qarzidan ayirish</option>
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Qo'shimcha izoh
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ixtiyoriy izoh..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                />
              </div>

              <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 flex items-center justify-between">
                <span className="text-sm font-semibold text-rose-900">Qaytarish summasi:</span>
                <span className="text-lg font-extrabold text-rose-700">
                  {formatUZS(estimatedReturnTotal)}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setReturningSale(null)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={submitting || estimatedReturnTotal <= 0}
                  className="flex-1 min-h-[44px] rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 disabled:opacity-50"
                >
                  {submitting ? 'Saqlanmoqda...' : 'Vozvratni tasdiqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ReceiptModal
        sale={receiptModalSale}
        settings={settings}
        onClose={() => setReceiptModalSale(null)}
      />
    </div>
  );
};
