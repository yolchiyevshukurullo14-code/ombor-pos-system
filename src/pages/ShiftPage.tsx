import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Clock, Copy, Lock, Play, Printer, Send, X } from 'lucide-react';
import { db } from '../db/db';
import type { AppSettings, Shift, UserRole } from '../types/models';
import { formatDateTime, formatUZS, roundMoney } from '../utils/formatters';
import {
  buildZReportText,
  closeShift,
  computeShiftBreakdown,
  openNewShift,
} from '../utils/ledger';
import { getTelegramConfig, isTelegramConfigured, sendTelegramMessage } from '../utils/telegram';
import { useToast } from '../components/Toast';

interface ShiftPageProps {
  role: UserRole;
  operatorName: string;
  settings: AppSettings;
}

export const ShiftPage: React.FC<ShiftPageProps> = ({
  role,
  operatorName,
  settings,
}) => {
  const { showToast } = useToast();

  const openShift = useLiveQuery(() => db.shifts.where('status').equals('OPEN').first(), []);
  const closedShifts =
    useLiveQuery(
      () => db.shifts.where('status').equals('CLOSED').reverse().sortBy('closed_at'),
      []
    ) ?? [];
  const allSales = useLiveQuery(() => db.sales.toArray(), []) ?? [];
  const allReturns = useLiveQuery(() => db.returns.toArray(), []) ?? [];

  const [openingCash, setOpeningCash] = useState('200000');
  const [actualCash, setActualCash] = useState('');
  const [actualCard, setActualCard] = useState('');
  const [discrepancyNote, setDiscrepancyNote] = useState('');
  const [closing, setClosing] = useState(false);

  const [reportModalShift, setReportModalShift] = useState<Shift | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const breakdown = useMemo(() => {
    if (!openShift) return null;
    const shiftSales = allSales.filter((s) => s.shift_id === openShift.id);
    const shiftReturns = allReturns.filter((r) => r.shift_id === openShift.id);
    return computeShiftBreakdown(openShift, shiftSales, shiftReturns);
  }, [openShift, allSales, allReturns]);

  const actualCashNum =
    actualCash === '' ? (breakdown?.expectedCash ?? 0) : roundMoney(Number(actualCash) || 0);
  const actualCardNum =
    actualCard === '' ? (breakdown?.expectedCard ?? 0) : roundMoney(Number(actualCard) || 0);
  const cashDiff = breakdown ? roundMoney(actualCashNum - breakdown.expectedCash) : 0;
  const cardDiff = breakdown ? roundMoney(actualCardNum - breakdown.expectedCard) : 0;
  const hasDiscrepancy = cashDiff !== 0 || cardDiff !== 0;

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await openNewShift({
        openingCash: Number(openingCash) || 0,
        operatorName,
      });
      showToast('Yangi smena ochildi!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xatolik', 'error');
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openShift || !breakdown) return;
    setClosing(true);
    try {
      const closed = await closeShift({
        shiftId: openShift.id,
        actualCash: actualCashNum,
        actualCard: actualCardNum,
        discrepancyNote,
        operatorName,
        operatorRole: role,
      });
      setActualCash('');
      setActualCard('');
      setDiscrepancyNote('');
      setReportModalShift(closed);
      showToast(`Smena yopildi: ${closed.shift_number}`, 'success');

      const tgCfg = getTelegramConfig();
      if (tgCfg.autoSendOnShiftClose && isTelegramConfigured(tgCfg) && closed.closed_report_text) {
        void sendTelegramMessage(closed.closed_report_text, tgCfg).then((res) => {
          if (res.ok) {
            showToast('Z-Hisobot Telegramga yuborildi!', 'success');
          } else {
            showToast(res.error || "Telegramga yuborib bo'lmadi", 'warning');
          }
        });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Smena yopishda xatolik', 'error');
    } finally {
      setClosing(false);
    }
  };

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      showToast('Z-Hisobot matni nusxalandi (Telegramga yuborishingiz mumkin)', 'success');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      showToast("Nusxalab bo'lmadi", 'error');
    }
  };

  const livePreviewReport =
    openShift && breakdown
      ? buildZReportText({
          storeName: settings.store_name,
          shift: openShift,
          breakdown,
          actualCash: actualCashNum,
          actualCard: actualCardNum,
          closedAt: new Date().toISOString(),
          closedBy: operatorName,
          discrepancyNote,
        })
      : '';

  const renderDiffBadge = (diff: number) => {
    if (diff === 0) {
      return (
        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
          To'g'ri (0 so'm)
        </span>
      );
    }
    if (diff > 0) {
      return (
        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
          Ortiqcha (+{formatUZS(diff)})
        </span>
      );
    }
    return (
      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
        Kamomad ({formatUZS(diff)})
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Smena & Z-Hisobot</h1>
        <p className="text-sm text-slate-500">
          Kassa smenasini ochish, naqd/karta/nasiya hisob-kitobi va smenani yopish
        </p>
      </div>

      {!openShift ? (
        <form
          onSubmit={handleOpenShift}
          className="sf-surface rounded-2xl p-6 shadow-sm max-w-lg space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <Play className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-bold text-lg text-slate-900">Yangi smenani ochish</h2>
              <p className="text-xs text-slate-500">Hozircha faol smena yo'q</p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Boshlang'ich kassa naqd puli (so'm)
            </label>
            <input
              type="number"
              min={0}
              required
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3 text-base font-bold"
            />
          </div>

          <button
            type="submit"
            className="w-full min-h-[46px] rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700"
          >
            Smenani ochish
          </button>
        </form>
      ) : (
        breakdown && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Live Breakdown */}
            <div className="lg:col-span-7 sf-surface rounded-2xl shadow-sm overflow-hidden">
              <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-emerald-400" />
                  <div>
                    <div className="font-bold">{openShift.shift_number} (Faol)</div>
                    <div className="text-xs text-slate-300">
                      Ochilgan: {formatDateTime(openShift.opened_at)} · {openShift.opened_by}
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold">
                  OCHIQ
                </span>
              </div>

              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                    <div className="text-xs font-semibold text-emerald-800">Kutilayotgan naqd</div>
                    <div className="text-lg font-extrabold text-emerald-950 mt-1">
                      {formatUZS(breakdown.expectedCash)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
                    <div className="text-xs font-semibold text-blue-800">Kutilayotgan karta</div>
                    <div className="text-lg font-extrabold text-blue-950 mt-1">
                      {formatUZS(breakdown.expectedCard)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                    <div className="text-xs font-semibold text-amber-800">Jami nasiya</div>
                    <div className="text-lg font-extrabold text-amber-950 mt-1">
                      {formatUZS(breakdown.netNasiya)}
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 text-sm">
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Boshlang'ich naqd</span>
                    <span className="font-semibold">{formatUZS(breakdown.openingCash)}</span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Naqd savdo ({breakdown.salesCount} ta chek ichida)</span>
                    <span className="font-semibold text-emerald-700">
                      +{formatUZS(breakdown.cashSales)}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Naqd qarz to'lovlari</span>
                    <span className="font-semibold text-emerald-700">
                      +{formatUZS(breakdown.debtCollectionsCash)}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Naqd vozvrat</span>
                    <span className="font-semibold text-rose-600">
                      -{formatUZS(breakdown.returnsCash)}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Karta savdo</span>
                    <span className="font-semibold text-blue-700">
                      +{formatUZS(breakdown.cardSales)}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Karta qarz to'lovlari</span>
                    <span className="font-semibold text-blue-700">
                      +{formatUZS(breakdown.debtCollectionsCard)}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Karta vozvrat</span>
                    <span className="font-semibold text-rose-600">
                      -{formatUZS(breakdown.returnsCard)}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Nasiya savdo / Vozvrat</span>
                    <span className="font-semibold text-amber-700">
                      {formatUZS(breakdown.nasiyaSales)} / -{formatUZS(breakdown.returnsNasiya)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Close Shift Form */}
            <form
              onSubmit={handleCloseShift}
              className="lg:col-span-5 sf-surface rounded-2xl p-4 sm:p-5 shadow-sm space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Lock className="w-5 h-5 text-rose-600" />
                <h2 className="font-bold text-lg text-slate-900">Smenani yopish (Z-Hisobot)</h2>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-xs font-semibold text-slate-600">
                    Haqiqiy naqd (kassada sanalgan)
                  </label>
                  {renderDiffBadge(cashDiff)}
                </div>
                <input
                  type="number"
                  min={0}
                  value={actualCash}
                  onChange={(e) => setActualCash(e.target.value)}
                  placeholder={String(breakdown.expectedCash)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base font-bold"
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-xs font-semibold text-slate-600">
                    Haqiqiy karta (terminal Z-cheki)
                  </label>
                  {renderDiffBadge(cardDiff)}
                </div>
                <input
                  type="number"
                  min={0}
                  value={actualCard}
                  onChange={(e) => setActualCard(e.target.value)}
                  placeholder={String(breakdown.expectedCard)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Tafovut izohi {hasDiscrepancy ? '* (Majburiy)' : '(ixtiyoriy)'}
                </label>
                <textarea
                  rows={2}
                  required={hasDiscrepancy}
                  value={discrepancyNote}
                  onChange={(e) => setDiscrepancyNote(e.target.value)}
                  placeholder="Kamomad yoki ortiqcha pul sababini yozing..."
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-base"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyText(livePreviewReport, 'live')}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1.5"
                >
                  {copiedId === 'live' ? (
                    <Check className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  Matnni nusxalash
                </button>
                <button
                  type="submit"
                  disabled={closing}
                  className="flex-1 min-h-[44px] rounded-xl bg-rose-600 text-white text-sm font-bold hover:bg-rose-700 disabled:opacity-50"
                >
                  {closing ? 'Yopilmoqda...' : 'Smenani yopish'}
                </button>
              </div>
            </form>
          </div>
        )
      )}

      {/* Closed Shifts History */}
      <div className="sf-surface rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200">
          <h2 className="font-bold text-slate-900">Yopilgan smenalar tarixi ({closedShifts.length})</h2>
        </div>
        {closedShifts.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            Hali yopilgan smenalar mavjud emas.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {[...closedShifts].reverse().map((s) => (
              <div
                key={s.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-900">{s.shift_number}</span>
                    {renderDiffBadge(s.cash_difference ?? 0)}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {formatDateTime(s.opened_at)} — {formatDateTime(s.closed_at)} · Yopdi:{' '}
                    {s.closed_by}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-right text-xs mr-2">
                    <div>
                      Naqd: <span className="font-bold">{formatUZS(s.actual_cash ?? 0)}</span>
                    </div>
                    <div>
                      Karta: <span className="font-bold">{formatUZS(s.actual_card ?? 0)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReportModalShift(s)}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Z-Hisobot
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Z-Report Snapshot Modal */}
      {reportModalShift && (
        <>
          <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
              <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
                <h3 className="font-semibold">Z-Hisobot: {reportModalShift.shift_number}</h3>
                <button
                  type="button"
                  onClick={() => setReportModalShift(null)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-4 overflow-y-auto bg-slate-100">
                <pre className="bg-white p-4 rounded-xl border border-slate-200 font-mono text-xs whitespace-pre-wrap text-slate-800">
                  {reportModalShift.closed_report_text || 'Hisobot matni mavjud emas'}
                </pre>
              </div>
              <div className="p-4 border-t border-slate-200 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void sendTelegramMessage(reportModalShift.closed_report_text || '').then(
                      (res) => {
                        if (res.ok) {
                          showToast('Z-Hisobot Telegramga yuborildi!', 'success');
                        } else {
                          showToast(res.error || "Telegramga yuborib bo'lmadi", 'error');
                        }
                      }
                    )
                  }
                  className="w-full min-h-[42px] rounded-xl bg-sky-50 border border-sky-200 text-sky-800 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-sky-100"
                >
                  <Send className="w-4 h-4" />
                  Telegramga yuborish
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      reportModalShift.closed_report_text || '',
                      reportModalShift.id
                    )
                  }
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 flex items-center justify-center gap-2"
                >
                  {copiedId === reportModalShift.id ? (
                    <Check className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  Nusxalash
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex-1 min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <Printer className="w-4 h-4" />
                  Chop etish
                </button>
              </div>
            </div>
          </div>

          <div className="print-only-area">
            <pre className="whitespace-pre-wrap font-mono text-[11px] leading-snug">
              {reportModalShift.closed_report_text}
            </pre>
          </div>
        </>
      )}
    </div>
  );
};
