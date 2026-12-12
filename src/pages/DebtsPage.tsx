import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  Banknote,
  CreditCard,
  Edit3,
  History,
  Phone,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { db } from '../db/db';
import type { CustomerDebt, DebtPaymentMethod } from '../types/models';
import {
  formatDate,
  formatDateTime,
  formatUZS,
  isOverdueDate,
} from '../utils/formatters';
import {
  createManualDebtor,
  recordDebtPayment,
  updateCustomerDebtInfo,
} from '../utils/ledger';
import { useToast } from '../components/Toast';

interface DebtsPageProps {
  operatorName: string;
}

export const DebtsPage: React.FC<DebtsPageProps> = ({ operatorName }) => {
  const { showToast } = useToast();
  const debtors =
    useLiveQuery(() => db.customers_debts.orderBy('updated_at').reverse().toArray(), []) ?? [];

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'WITH_DEBT' | 'OVERDUE' | 'SETTLED'>('WITH_DEBT');

  const [payCustomer, setPayCustomer] = useState<CustomerDebt | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<DebtPaymentMethod>('NAQD');
  const [payNote, setPayNote] = useState('');
  const [paying, setPaying] = useState(false);

  const [historyCustomer, setHistoryCustomer] = useState<CustomerDebt | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<CustomerDebt | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editNote, setEditNote] = useState('');

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newDebt, setNewDebt] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newNote, setNewNote] = useState('');

  const summary = useMemo(() => {
    let totalDebt = 0;
    let activeDebtors = 0;
    let overdueCount = 0;
    for (const d of debtors) {
      if (d.total_debt > 0) {
        totalDebt += d.total_debt;
        activeDebtors++;
        if (isOverdueDate(d.due_date)) overdueCount++;
      }
    }
    return { totalDebt, activeDebtors, overdueCount };
  }, [debtors]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return debtors.filter((d) => {
      if (filter === 'WITH_DEBT' && d.total_debt <= 0) return false;
      if (filter === 'OVERDUE' && !(d.total_debt > 0 && isOverdueDate(d.due_date))) return false;
      if (filter === 'SETTLED' && d.total_debt > 0) return false;
      if (!q) return true;
      return (
        d.full_name.toLowerCase().includes(q) ||
        d.phone.toLowerCase().includes(q) ||
        d.note.toLowerCase().includes(q)
      );
    });
  }, [debtors, filter, search]);

  const openPayModal = (customer: CustomerDebt) => {
    setPayCustomer(customer);
    setPayAmount(String(customer.total_debt));
    setPayMethod('NAQD');
    setPayNote('');
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCustomer) return;
    setPaying(true);
    try {
      await recordDebtPayment({
        customerId: payCustomer.id,
        amount: Number(payAmount) || 0,
        paymentMethod: payMethod,
        note: payNote,
        operatorName,
      });
      showToast(`${payCustomer.full_name} qarzi bo'yicha to'lov qabul qilindi`, 'success');
      setPayCustomer(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xatolik', 'error');
    } finally {
      setPaying(false);
    }
  };

  const openEditModal = (c: CustomerDebt) => {
    setEditingCustomer(c);
    setEditName(c.full_name);
    setEditPhone(c.phone);
    setEditDueDate(c.due_date ?? '');
    setEditNote(c.note);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    try {
      await updateCustomerDebtInfo({
        customerId: editingCustomer.id,
        full_name: editName,
        phone: editPhone,
        due_date: editDueDate || undefined,
        note: editNote,
      });
      showToast("Mijoz ma'lumotlari yangilandi", 'success');
      setEditingCustomer(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xatolik', 'error');
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createManualDebtor({
        full_name: newName,
        phone: newPhone,
        initial_debt: Number(newDebt) || 0,
        due_date: newDueDate || undefined,
        note: newNote,
        operatorName,
      });
      showToast("Yangi mijoz qarz daftariga qo'shildi", 'success');
      setNewModalOpen(false);
      setNewName('');
      setNewPhone('');
      setNewDebt('');
      setNewDueDate('');
      setNewNote('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xatolik', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Qarz daftari (Nasiya)</h1>
          <p className="text-sm text-slate-500">
            Mijozlar qarzlari, to'lovlar tarixi va muddati o'tgan nasiyalar
          </p>
        </div>
        <button
          type="button"
          onClick={() => setNewModalOpen(true)}
          className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700"
        >
          <UserPlus className="w-4 h-4" />
          Yangi mijoz / qarz
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-semibold uppercase text-slate-500">Umumiy nasiya</div>
          <div className="mt-1.5 text-2xl font-extrabold text-amber-700">
            {formatUZS(summary.totalDebt)}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-semibold uppercase text-slate-500">Qarzdor mijozlar</div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900">
            {summary.activeDebtors} ta
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-semibold uppercase text-slate-500">Muddati o'tgan</div>
          <div className="mt-1.5 text-2xl font-extrabold text-rose-600">
            {summary.overdueCount} ta
          </div>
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
            placeholder="Ism yoki telefon raqam..."
            className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-10 pr-3 text-base focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'WITH_DEBT' as const, label: 'Qarzdorlar' },
            { id: 'OVERDUE' as const, label: "Muddati o'tgan" },
            { id: 'ALL' as const, label: 'Barchasi' },
            { id: 'SETTLED' as const, label: 'Yopilgan' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold transition ${
                filter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
          <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          Tanlangan filtr bo'yicha mijozlar topilmadi.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((c) => {
            const overdue = c.total_debt > 0 && isOverdueDate(c.due_date);
            return (
              <div
                key={c.id}
                className={`rounded-2xl bg-white border p-4 shadow-sm space-y-3 ${
                  overdue ? 'border-rose-300' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-slate-900">{c.full_name}</h3>
                      {overdue && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                          <AlertCircle className="w-3 h-3" />
                          Muddati o'tgan
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <Phone className="w-3.5 h-3.5" />
                      {c.phone ? (
                        <a href={`tel:${c.phone}`} className="hover:underline text-slate-700 font-medium">
                          {c.phone}
                        </a>
                      ) : (
                        'Telefon kiritilmagan'
                      )}
                    </div>
                    {c.due_date && (
                      <div className="text-xs text-slate-500 mt-0.5">
                        Muddat: <span className="font-semibold">{formatDate(c.due_date)}</span>
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs text-slate-500">Qarz miqdori</div>
                    <div
                      className={`text-lg font-extrabold ${
                        c.total_debt > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatUZS(c.total_debt)}
                    </div>
                  </div>
                </div>

                {c.note && (
                  <div className="text-xs text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5">
                    {c.note}
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(c)}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1"
                    title="Mijoz ma'lumotlarini tahrirlash"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryCustomer(c)}
                    className="flex-1 min-h-[42px] rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1.5"
                  >
                    <History className="w-4 h-4" />
                    Tarix ({c.history.length})
                  </button>
                  {c.total_debt > 0 && (
                    <button
                      type="button"
                      onClick={() => openPayModal(c)}
                      className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 flex items-center justify-center gap-1.5"
                    >
                      <Banknote className="w-4 h-4" />
                      Qarzni so'ndirish
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pay Debt Modal */}
      {payCustomer && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
              <div>
                <h3 className="font-semibold">Qarzni so'ndirish</h3>
                <p className="text-xs text-slate-300">{payCustomer.full_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setPayCustomer(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePaymentSubmit} className="p-4 space-y-4">
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 flex justify-between text-sm">
                <span className="text-amber-800">Mavjud qarz:</span>
                <span className="font-bold text-amber-900">
                  {formatUZS(payCustomer.total_debt)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  To'lov summasi (so'm) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={payCustomer.total_debt}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  To'lov usuli
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPayMethod('NAQD')}
                    className={`min-h-[44px] rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 ${
                      payMethod === 'NAQD'
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    <Banknote className="w-4 h-4" />
                    Naqd
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethod('KARTA')}
                    className={`min-h-[44px] rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 ${
                      payMethod === 'KARTA'
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    <CreditCard className="w-4 h-4" />
                    Karta
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Izoh</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Masalan: Qisman to'lov"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPayCustomer(null)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={paying}
                  className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {paying ? 'Saqlanmoqda...' : 'Tasdiqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* History Drawer/Modal */}
      {historyCustomer && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh]">
            <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
              <div>
                <h3 className="font-semibold">{historyCustomer.full_name}</h3>
                <p className="text-xs text-slate-300">
                  Joriy qarz: {formatUZS(historyCustomer.total_debt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryCustomer(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto divide-y divide-slate-100">
              {historyCustomer.history.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-6">Tarix bo'sh.</p>
              ) : (
                historyCustomer.history.map((h) => {
                  const isAdd = h.type === 'DEBT_ADDED';
                  return (
                    <div key={h.id} className="py-3 flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          {h.type === 'DEBT_ADDED'
                            ? 'Qarz qo\'shildi'
                            : h.type === 'PAYMENT'
                              ? `To'lov qabul qilindi (${h.payment_method ?? 'NAQD'})`
                              : 'Vozvrat orqali kamaytirildi'}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatDateTime(h.created_at)} · {h.operator_name}
                        </div>
                        {h.note && <div className="text-xs text-slate-600 mt-0.5">{h.note}</div>}
                      </div>
                      <div
                        className={`font-bold text-sm shrink-0 ${
                          isAdd ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {isAdd ? '+' : '-'}
                        {formatUZS(h.amount)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Debtor Modal */}
      {editingCustomer && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
              <h3 className="font-semibold">Mijozni tahrirlash</h3>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">F.I.Sh *</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Telefon</label>
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Qaytarish muddati
                  </label>
                  <input
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Izoh</label>
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
                >
                  Saqlash
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Debtor Modal */}
      {newModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
              <h3 className="font-semibold">Yangi mijoz / qarz yozuvi</h3>
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateManual} className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">F.I.Sh *</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Masalan: Akmal Rustamov"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Telefon</label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="+998 90 ..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Qaytarish muddati
                  </label>
                  <input
                    type="date"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Boshlang'ich qarz (so'm)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newDebt}
                  onChange={(e) => setNewDebt(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Izoh</label>
                <input
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewModalOpen(false)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
                >
                  Saqlash
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
