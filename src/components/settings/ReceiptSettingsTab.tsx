import React, { useEffect, useState } from 'react';
import { Printer, Receipt, Save } from 'lucide-react';
import type {
  AppSettings,
  CurrencyCode,
  ReceiptPaperWidth,
  UserRole,
} from '../../types/models';
import { updateStoreSettings } from '../../utils/ledger';
import { ReceiptPreviewCard } from '../ReceiptPreviewCard';
import { useToast } from '../Toast';

interface ReceiptSettingsTabProps {
  settings?: AppSettings | null;
  operatorName: string;
  role: UserRole;
}

export const ReceiptSettingsTab: React.FC<ReceiptSettingsTabProps> = ({
  settings,
  operatorName,
  role,
}) => {
  const { showToast } = useToast();

  const [storeName, setStoreName] = useState(settings?.store_name ?? 'SavdoFlow');
  const [storePhone, setStorePhone] = useState(settings?.store_phone ?? '');
  const [storeAddress, setStoreAddress] = useState(settings?.store_address ?? '');
  const [storeTin, setStoreTin] = useState(settings?.store_tin ?? '');
  const [currency, setCurrency] = useState<CurrencyCode>(settings?.currency ?? 'UZS');
  const [taxRate, setTaxRate] = useState(String(settings?.tax_rate_percent ?? 0));
  const [receiptFooter, setReceiptFooter] = useState(
    settings?.receipt_footer ?? 'Xaridingiz uchun rahmat!'
  );
  const [paperWidth, setPaperWidth] = useState<ReceiptPaperWidth>(
    settings?.receipt_paper_width ?? '80mm'
  );
  const [showLogo, setShowLogo] = useState(settings?.receipt_show_logo ?? true);
  const [showQr, setShowQr] = useState(settings?.receipt_show_qr ?? true);
  const [showTaxDiscount, setShowTaxDiscount] = useState(
    settings?.receipt_show_tax_discount ?? true
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setStoreName(settings?.store_name ?? 'SavdoFlow');
    setStorePhone(settings?.store_phone ?? '');
    setStoreAddress(settings?.store_address ?? '');
    setStoreTin(settings?.store_tin ?? '');
    setCurrency(settings?.currency ?? 'UZS');
    setTaxRate(String(settings?.tax_rate_percent ?? 0));
    setReceiptFooter(settings?.receipt_footer ?? 'Xaridingiz uchun rahmat!');
    setPaperWidth(settings?.receipt_paper_width ?? '80mm');
    setShowLogo(settings?.receipt_show_logo ?? true);
    setShowQr(settings?.receipt_show_qr ?? true);
    setShowTaxDiscount(settings?.receipt_show_tax_discount ?? true);
  }, [settings]);

  const livePreviewSettings: Partial<AppSettings> = {
    store_name: storeName,
    store_phone: storePhone,
    store_address: storeAddress,
    store_tin: storeTin,
    currency,
    tax_rate_percent: Number(taxRate) || 0,
    receipt_footer: receiptFooter,
    receipt_paper_width: paperWidth,
    receipt_show_logo: showLogo,
    receipt_show_qr: showQr,
    receipt_show_tax_discount: showTaxDiscount,
    active_operator_name: operatorName,
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateStoreSettings({
        store_name: storeName,
        store_phone: storePhone,
        store_address: storeAddress,
        store_tin: storeTin,
        currency,
        tax_rate_percent: Number(taxRate) || 0,
        receipt_footer: receiptFooter,
        receipt_paper_width: paperWidth,
        receipt_show_logo: showLogo,
        receipt_show_qr: showQr,
        receipt_show_tax_discount: showTaxDiscount,
        operatorName,
        operatorRole: role,
      });
      showToast("Asosiy va chek sozlamalari saqlandi", 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Saqlashda xatolik', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Receipt className="w-5 h-5 text-emerald-600" />
            <h2 className="font-bold text-slate-900">
              Do'kon va chek (Receipt) dizayni sozlamalari
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Do'kon / Ombor nomi *
              </label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Telefon raqami
              </label>
              <input
                type="text"
                value={storePhone}
                onChange={(e) => setStorePhone(e.target.value)}
                placeholder="+998 90 ..."
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Manzil
              </label>
              <input
                type="text"
                value={storeAddress}
                onChange={(e) => setStoreAddress(e.target.value)}
                placeholder="Shahar, tuman, ko'cha"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                STIR (INN)
              </label>
              <input
                type="text"
                value={storeTin}
                onChange={(e) => setStoreTin(e.target.value)}
                placeholder="301234567"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base font-mono focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Valyuta turi
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium"
              >
                <option value="UZS">UZS (so'm)</option>
                <option value="USD">USD ($)</option>
                <option value="RUB">RUB (₽)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Soliq / QQS stavkasi (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Chek pastki qismi (Footer matni)
            </label>
            <input
              type="text"
              value={receiptFooter}
              onChange={(e) => setReceiptFooter(e.target.value)}
              placeholder="Xaridingiz uchun rahmat!"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Termal printer qog'oz kengligi
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {(['58mm', '80mm'] as ReceiptPaperWidth[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setPaperWidth(w)}
                  className={`min-h-[44px] rounded-xl border text-sm font-semibold transition ${
                    paperWidth === w
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {w} termal lenta
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-1">
            {[
              {
                label: "Chekda do'kon logotipini ko'rsatish",
                checked: showLogo,
                onChange: setShowLogo,
              },
              {
                label: "Chekda QR-kod ko'rsatish",
                checked: showQr,
                onChange: setShowQr,
              },
              {
                label: "QQS va chegirma qatorlarini ko'rsatish",
                checked: showTaxDiscount,
                onChange: setShowTaxDiscount,
              },
            ].map((item) => (
              <label
                key={item.label}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 cursor-pointer"
              >
                <span className="text-sm font-medium text-slate-800">{item.label}</span>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) => item.onChange(e.target.checked)}
                  className="h-5 w-5 rounded accent-emerald-600"
                />
              </label>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 flex items-center justify-center gap-2"
            >
              <Printer className="w-4 h-4" />
              Sinov chekini chop etish
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[46px] px-5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saqlanmoqda...' : 'Sozlamalarni saqlash'}
            </button>
          </div>
        </form>

        <div className="lg:col-span-5 rounded-2xl bg-slate-100 border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800">
              Jonli ko'rish (Live Receipt Preview)
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-xs font-mono font-semibold text-slate-700">
              {paperWidth}
            </span>
          </div>
          <ReceiptPreviewCard settings={livePreviewSettings} />
        </div>
      </div>

      <div className="print-only-area">
        <ReceiptPreviewCard settings={livePreviewSettings} />
      </div>
    </>
  );
};
