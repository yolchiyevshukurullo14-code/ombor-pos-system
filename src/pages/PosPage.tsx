import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Banknote,
  Clock,
  CreditCard,
  Minus,
  Plus,
  ScanBarcode,
  Search,
  ShoppingBag,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { db } from '../db/db';
import type {
  AppSettings,
  PageRoute,
  PaymentMethod,
  Product,
  Sale,
  UserRole,
} from '../types/models';
import { formatNumber, formatUZS, roundMoney, roundQty } from '../utils/formatters';
import { computeStockMap, executeSale, openNewShift } from '../utils/ledger';
import { useBarcodeListener } from '../hooks/useBarcodeListener';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { ReceiptModal } from '../components/ReceiptModal';
import { useToast } from '../components/Toast';

interface PosPageProps {
  role: UserRole;
  operatorName: string;
  settings: AppSettings;
  onNavigate: (page: PageRoute) => void;
}

interface CartItem {
  product: Product;
  quantity: number;
  discount_amount: number;
}

export const PosPage: React.FC<PosPageProps> = ({
  role,
  operatorName,
  settings,
  onNavigate,
}) => {
  const { showToast } = useToast();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const movements = useLiveQuery(() => db.stock_movements.toArray(), []) ?? [];
  const debtors = useLiveQuery(() => db.customers_debts.orderBy('full_name').toArray(), []) ?? [];
  const openShift = useLiveQuery(() => db.shifts.where('status').equals('OPEN').first(), []);

  const stockMap = useMemo(() => computeStockMap(movements), [movements]);
  const activeProducts = useMemo(() => products.filter((p) => p.is_active), [products]);
  const quickItems = useMemo(
    () => activeProducts.filter((p) => p.is_quick_item),
    [activeProducts]
  );

  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orderDiscount, setOrderDiscount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('NAQD');
  const [tenderedCash, setTenderedCash] = useState('');
  const [upfrontNasiyaCash, setUpfrontNasiyaCash] = useState('0');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [inlineNewCustomer, setInlineNewCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustDueDate, setNewCustDueDate] = useState('');

  const [scannerOpen, setScannerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [completedSale, setCompletedSale] = useState<{ sale: Sale; tendered?: number } | null>(
    null
  );

  const [quickOpenShiftCash, setQuickOpenShiftCash] = useState('200000');

  const filteredSearchProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return activeProducts
      .filter((p) => p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q))
      .slice(0, 12);
  }, [activeProducts, search]);

  const allowZeroStockSale = Boolean(settings?.allow_zero_stock_sale);

  const addProductToCart = useCallback(
    (product: Product) => {
      const available = stockMap.get(product.id) ?? 0;
      setCart((prev) => {
        const existing = prev.find((c) => c.product.id === product.id);
        const step = 1;
        const nextQty = existing ? roundQty(existing.quantity + step) : step;
        if (!allowZeroStockSale && available < nextQty) {
          showToast(
            `Omborda yetarli qoldiq yo'q: ${product.name} (${formatNumber(available)} ${product.unit})`,
            'warning'
          );
          return prev;
        }
        if (existing) {
          return prev.map((c) =>
            c.product.id === product.id ? { ...c, quantity: nextQty } : c
          );
        }
        return [...prev, { product, quantity: step, discount_amount: 0 }];
      });
    },
    [stockMap, allowZeroStockSale, showToast]
  );

  const handleBarcodeMatch = useCallback(
    (code: string) => {
      const clean = code.trim();
      const found = activeProducts.find((p) => p.barcode === clean);
      if (!found) {
        showToast(`Shtrix-kod topilmadi: ${clean}`, 'error');
        return;
      }
      const available = stockMap.get(found.id) ?? 0;
      if (!allowZeroStockSale && available <= 0) {
        showToast(`${found.name} omborda qolmagan!`, 'warning');
        return;
      }
      addProductToCart(found);
      showToast(`Savatga qo'shildi: ${found.name}`, 'success');
    },
    [activeProducts, stockMap, allowZeroStockSale, addProductToCart, showToast]
  );

  // Global USB/Keyboard barcode listener when no modal is open
  useBarcodeListener(handleBarcodeMatch, !scannerOpen && !completedSale);

  const totals = useMemo(() => {
    let subtotal = 0;
    let itemDiscounts = 0;
    for (const c of cart) {
      const gross = roundMoney(c.quantity * c.product.sell_price);
      const disc = Math.min(gross, Math.max(0, roundMoney(c.discount_amount)));
      subtotal += gross;
      itemDiscounts += disc;
    }
    const afterItems = roundMoney(subtotal - itemDiscounts);
    const orderDisc = Math.min(afterItems, Math.max(0, roundMoney(Number(orderDiscount) || 0)));
    const total = roundMoney(afterItems - orderDisc);
    return {
      subtotal: roundMoney(subtotal),
      discountTotal: roundMoney(itemDiscounts + orderDisc),
      total,
    };
  }, [cart, orderDiscount]);

  const tenderedNum = tenderedCash === '' ? totals.total : roundMoney(Number(tenderedCash) || 0);
  const changeAmount = paymentMethod === 'NAQD' ? roundMoney(tenderedNum - totals.total) : 0;

  const handleCheckout = useCallback(
    async (overrideMethod?: PaymentMethod) => {
      const method = overrideMethod ?? paymentMethod;
      if (cart.length === 0) {
        showToast("Savat bo'sh!", 'warning');
        return;
      }
      if (!openShift) {
        showToast("Avval smenani oching!", 'error');
        return;
      }

      if (method === 'NAQD' && tenderedNum < totals.total) {
        showToast("Olingan naqd pul jami summadan kam!", 'error');
        return;
      }

      setSubmitting(true);
      try {
        const sale = await executeSale({
          items: cart.map((c) => ({
            product: c.product,
            quantity: c.quantity,
            discount_amount: c.discount_amount,
          })),
          orderDiscount: Number(orderDiscount) || 0,
          paymentMethod: method,
          tenderedCash: method === 'NAQD' ? tenderedNum : undefined,
          upfrontCashForNasiya: method === 'NASIYA' ? Number(upfrontNasiyaCash) || 0 : undefined,
          customerId: method === 'NASIYA' && !inlineNewCustomer ? selectedCustomerId : undefined,
          newCustomer:
            method === 'NASIYA' && inlineNewCustomer
              ? {
                  full_name: newCustName,
                  phone: newCustPhone,
                  due_date: newCustDueDate || undefined,
                }
              : undefined,
          operatorName,
          operatorRole: role,
        });

        setCompletedSale({
          sale,
          tendered: method === 'NAQD' ? tenderedNum : undefined,
        });
        setCart([]);
        setOrderDiscount('0');
        setTenderedCash('');
        setUpfrontNasiyaCash('0');
        setNewCustName('');
        setNewCustPhone('');
        setNewCustDueDate('');
        showToast(`Savdo yakunlandi: ${sale.receipt_number}`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Sotuvda xatolik', 'error');
      } finally {
        setSubmitting(false);
      }
    },
    [
      paymentMethod,
      cart,
      openShift,
      tenderedNum,
      totals.total,
      orderDiscount,
      upfrontNasiyaCash,
      inlineNewCustomer,
      selectedCustomerId,
      newCustName,
      newCustPhone,
      newCustDueDate,
      operatorName,
      role,
      showToast,
    ]
  );

  // Keyboard shortcuts: F2 search, F4 Naqd, F8 Karta
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        setPaymentMethod('NAQD');
        void handleCheckout('NAQD');
      } else if (e.key === 'F8') {
        e.preventDefault();
        setPaymentMethod('KARTA');
        void handleCheckout('KARTA');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCheckout]);

  const updateCartQty = (productId: string, newQty: number) => {
    const rounded = roundQty(newQty);
    if (rounded <= 0) {
      setCart((prev) => prev.filter((c) => c.product.id !== productId));
      return;
    }
    const available = stockMap.get(productId) ?? 0;
    if (!allowZeroStockSale && rounded > available) {
      showToast(`Maksimal qoldiq: ${formatNumber(available)}`, 'warning');
      return;
    }
    setCart((prev) =>
      prev.map((c) => (c.product.id === productId ? { ...c, quantity: rounded } : c))
    );
  };

  const updateCartItemDiscount = (productId: string, discountVal: number) => {
    setCart((prev) =>
      prev.map((c) =>
        c.product.id === productId
          ? { ...c, discount_amount: Math.max(0, roundMoney(discountVal)) }
          : c
      )
    );
  };

  const handleQuickOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await openNewShift({
        openingCash: Number(quickOpenShiftCash) || 0,
        operatorName,
      });
      showToast('Yangi smena ochildi!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xatolik', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {!openShift && (
        <form
          onSubmit={handleQuickOpenShift}
          className="rounded-2xl bg-amber-50 border border-amber-300 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-amber-900">
            <Clock className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <div className="font-bold text-sm">Faol smena ochilmagan</div>
              <div className="text-xs text-amber-800">
                Savdo qilish uchun boshlang'ich kassa naqd pulini kiritib smenani oching.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              value={quickOpenShiftCash}
              onChange={(e) => setQuickOpenShiftCash(e.target.value)}
              placeholder="Boshlang'ich naqd"
              className="w-36 min-h-[42px] rounded-xl border border-amber-300 bg-white px-3 text-base"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-amber-600 text-white text-sm font-semibold hover:bg-amber-700"
            >
              Smenani ochish
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Search, Scanner & Quick Tiles */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 shadow-sm space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && search.trim()) {
                      e.preventDefault();
                      const exact = activeProducts.find((p) => p.barcode === search.trim());
                      if (exact) {
                        addProductToCart(exact);
                        setSearch('');
                      } else if (filteredSearchProducts.length === 1) {
                        addProductToCart(filteredSearchProducts[0]);
                        setSearch('');
                      }
                    }
                  }}
                  placeholder="Tovar nomi yoki shtrix-kod (F2)..."
                  className="w-full min-h-[46px] rounded-xl border border-slate-300 pl-10 pr-3 text-base focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="min-h-[46px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center gap-2 hover:bg-slate-800 shrink-0"
              >
                <ScanBarcode className="w-5 h-5 text-emerald-400" />
                <span className="hidden sm:inline">Skaner</span>
              </button>
            </div>

            {filteredSearchProducts.length > 0 && (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 max-h-72 overflow-y-auto">
                {filteredSearchProducts.map((p) => {
                  const st = stockMap.get(p.id) ?? 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!allowZeroStockSale && st <= 0}
                      onClick={() => {
                        addProductToCart(p);
                        setSearch('');
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-emerald-50 disabled:opacity-45"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 truncate">{p.name}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {p.barcode || 'Kodsiz'} · Qoldiq: {formatNumber(st)} {p.unit}
                        </div>
                      </div>
                      <div className="font-bold text-sm text-emerald-700 shrink-0">
                        {formatUZS(p.sell_price)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick-add tiles */}
          <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-sm text-slate-800">Tezkor tovarlar (1-bosish)</h2>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Barcha tovarlar ({activeProducts.length})
              </button>
            </div>

            {quickItems.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                Tezkor tugmalar belgilanmagan. Ombor bo'limidan tovarlarni tezkor tugma qiling.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {quickItems.map((p) => {
                  const st = stockMap.get(p.id) ?? 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!allowZeroStockSale && st <= 0}
                      onClick={() => addProductToCart(p)}
                      className="min-h-[76px] rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left hover:border-emerald-500 hover:bg-emerald-50/60 active:scale-[0.99] transition disabled:opacity-45 flex flex-col justify-between"
                    >
                      <div className="font-semibold text-sm text-slate-900 line-clamp-2 leading-snug">
                        {p.name}
                      </div>
                      <div className="flex items-center justify-between gap-1 mt-2">
                        <span className="font-bold text-xs text-emerald-700">
                          {formatUZS(p.sell_price)}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                            st <= p.min_stock_alert
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {formatNumber(st)} {p.unit}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Cart & Checkout */}
        <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-emerald-400" />
              <h2 className="font-bold">Savat ({cart.length})</h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-xs font-semibold text-rose-300 hover:text-rose-200"
              >
                Tozalash
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
            {cart.length === 0 ? (
              <div className="py-10 px-4 text-center text-sm text-slate-400">
                Savat bo'sh. Shtrix-kodni skanerlang yoki chapdan tovar tanlang.
              </div>
            ) : (
              cart.map((c) => {
                const lineGross = roundMoney(c.quantity * c.product.sell_price);
                const lineNet = roundMoney(
                  Math.max(0, lineGross - Math.min(lineGross, c.discount_amount))
                );
                return (
                  <div key={c.product.id} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 truncate">
                          {c.product.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatUZS(c.product.sell_price)} / {c.product.unit}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => updateCartQty(c.product.id, 0)}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                        aria-label="O'chirish"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateCartQty(c.product.id, c.quantity - 1)}
                          className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-300 flex items-center justify-center hover:bg-slate-100"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <input
                          type="number"
                          min="0.01"
                          step={c.product.unit === 'dona' ? '1' : '0.1'}
                          value={c.quantity}
                          onChange={(e) => updateCartQty(c.product.id, Number(e.target.value) || 0)}
                          className="w-16 min-h-[38px] rounded-lg border border-slate-300 text-center text-sm font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => updateCartQty(c.product.id, c.quantity + 1)}
                          className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-300 flex items-center justify-center hover:bg-slate-100"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          value={c.discount_amount || ''}
                          onChange={(e) =>
                            updateCartItemDiscount(c.product.id, Number(e.target.value) || 0)
                          }
                          placeholder="Chegirma"
                          title="Qator chegirmasi (so'm)"
                          className="w-24 min-h-[38px] rounded-lg border border-slate-200 px-2 text-xs text-right"
                        />
                        <div className="font-bold text-sm text-slate-900 min-w-[92px] text-right">
                          {formatUZS(lineNet)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Summary & Payment */}
          <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">Buyurtma chegirmasi (so'm)</span>
              <input
                type="number"
                min={0}
                value={orderDiscount}
                onChange={(e) => setOrderDiscount(e.target.value)}
                className="w-32 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-right text-sm font-semibold"
              />
            </div>

            {totals.discountTotal > 0 && (
              <div className="flex justify-between text-xs text-slate-500">
                <span>Jami chegirma:</span>
                <span className="font-semibold text-rose-600">-{formatUZS(totals.discountTotal)}</span>
              </div>
            )}

            <div className="flex justify-between items-baseline pt-1 border-t border-slate-200">
              <span className="text-sm font-bold text-slate-700">TO'LOV JAMI:</span>
              <span className="text-2xl font-extrabold text-slate-900">
                {formatUZS(totals.total)}
              </span>
            </div>

            {/* Payment Method Tabs */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('NAQD')}
                className={`min-h-[44px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                  paymentMethod === 'NAQD'
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <Banknote className="w-4 h-4" />
                Naqd (F4)
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('KARTA')}
                className={`min-h-[44px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                  paymentMethod === 'KARTA'
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                Karta (F8)
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('NASIYA')}
                className={`min-h-[44px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                  paymentMethod === 'NASIYA'
                    ? 'border-amber-600 bg-amber-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <Users className="w-4 h-4" />
                Nasiya
              </button>
            </div>

            {paymentMethod === 'NAQD' && (
              <div className="space-y-2 rounded-xl bg-white border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">Olingan naqd pul:</span>
                  <input
                    type="number"
                    min={0}
                    value={tenderedCash}
                    onChange={(e) => setTenderedCash(e.target.value)}
                    placeholder={String(totals.total)}
                    className="w-36 min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-right font-bold"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTenderedCash(String(totals.total))}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    Aniq
                  </button>
                  {[10000, 20000, 50000, 100000, 200000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTenderedCash(String(preset))}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      {formatNumber(preset)}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-sm pt-1 border-t border-slate-100">
                  <span className="text-slate-600 font-medium">Qaytim:</span>
                  <span
                    className={`font-bold ${
                      changeAmount < 0 ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    {formatUZS(changeAmount)}
                  </span>
                </div>
              </div>
            )}

            {paymentMethod === 'NASIYA' && (
              <div className="space-y-2.5 rounded-xl bg-white border border-amber-200 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Mijozni tanlang</span>
                  <button
                    type="button"
                    onClick={() => setInlineNewCustomer((v) => !v)}
                    className="text-xs font-semibold text-amber-700 flex items-center gap-1 hover:underline"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {inlineNewCustomer ? 'Mavjud mijozlar' : 'Yangi mijoz'}
                  </button>
                </div>

                {!inlineNewCustomer ? (
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 px-2.5 text-sm bg-white"
                  >
                    <option value="">— Mijozni tanlang —</option>
                    {debtors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name} ({d.phone || 'telsiz'}) — Qarz: {formatUZS(d.total_debt)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={newCustName}
                      onChange={(e) => setNewCustName(e.target.value)}
                      placeholder="F.I.Sh *"
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-sm"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="tel"
                        value={newCustPhone}
                        onChange={(e) => setNewCustPhone(e.target.value)}
                        placeholder="+998 90 ..."
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-sm"
                      />
                      <input
                        type="date"
                        value={newCustDueDate}
                        onChange={(e) => setNewCustDueDate(e.target.value)}
                        title="Qaytarish muddati"
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-sm"
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-slate-600">Oldindan naqd to'lov:</span>
                  <input
                    type="number"
                    min={0}
                    max={totals.total}
                    value={upfrontNasiyaCash}
                    onChange={(e) => setUpfrontNasiyaCash(e.target.value)}
                    className="w-32 min-h-[38px] rounded-lg border border-slate-300 px-2.5 text-right text-sm font-semibold"
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={submitting || cart.length === 0 || !openShift}
              onClick={() => void handleCheckout()}
              className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold text-base hover:bg-emerald-700 disabled:opacity-50 shadow-sm transition"
            >
              {submitting ? 'Saqlanmoqda...' : `Sotuvni yakunlash · ${formatUZS(totals.total)}`}
            </button>
          </div>
        </div>
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeMatch}
        allowContinuous
        initialContinuous
        title="Kassa shtrix-kod skaneri"
      />

      <ReceiptModal
        sale={completedSale?.sale ?? null}
        tenderedCash={completedSale?.tendered}
        settings={settings}
        onClose={() => setCompletedSale(null)}
      />
    </div>
  );
};
