import React from 'react';
import { Check, Copy, Printer, X } from 'lucide-react';
import type { AppSettings, Sale } from '../types/models';
import { buildThermalReceiptText } from '../utils/ledger';
import { ReceiptPreviewCard } from './ReceiptPreviewCard';
import { useToast } from './Toast';

interface ReceiptModalProps {
  sale: Sale | null;
  settings: AppSettings;
  tenderedCash?: number;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  sale,
  settings,
  tenderedCash,
  onClose,
}) => {
  const { showToast } = useToast();
  const [copied, setCopied] = React.useState(false);

  if (!sale) return null;

  const receiptText = buildThermalReceiptText({ settings, sale, tenderedCash });
  const paperWidth = settings?.receipt_paper_width === '58mm' ? '58mm' : '80mm';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(receiptText);
      setCopied(true);
      showToast('Chek matni nusxalandi', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("Nusxalab bo'lmadi", 'error');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <>
      <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
          <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
            <div>
              <h3 className="font-semibold text-base">Savdo cheki ({paperWidth})</h3>
              <p className="text-xs text-slate-300 font-mono">{sale.receipt_number}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 overflow-y-auto flex-1 bg-slate-100">
            <ReceiptPreviewCard settings={settings} sale={sale} tenderedCash={tenderedCash} />
          </div>

          <div className="p-4 bg-white border-t border-slate-200 flex gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              Nusxalash
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <Printer className="w-4 h-4" />
              Chop etish ({paperWidth})
            </button>
          </div>
        </div>
      </div>

      <div className="print-only-area">
        <ReceiptPreviewCard settings={settings} sale={sale} tenderedCash={tenderedCash} />
      </div>
    </>
  );
};
