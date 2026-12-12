import React from 'react';
import type { AppSettings, Sale } from '../types/models';
import { formatDateTime, formatNumber, formatUZS, roundMoney } from '../utils/formatters';

interface ReceiptPreviewCardProps {
  settings: Partial<AppSettings>;
  sale?: Sale | null;
  tenderedCash?: number;
}

function buildQrModules(seedText: string): boolean[] {
  const size = 21;
  const cells = new Array<boolean>(size * size).fill(false);
  const setFinder = (ox: number, oy: number) => {
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const border = x === 0 || x === 6 || y === 0 || y === 6;
        const inner = x >= 2 && x <= 4 && y >= 2 && y <= 4;
        cells[(oy + y) * size + (ox + x)] = border || inner;
      }
    }
  };
  setFinder(0, 0);
  setFinder(size - 7, 0);
  setFinder(0, size - 7);

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inTopLeft = x < 8 && y < 8;
      const inTopRight = x >= size - 8 && y < 8;
      const inBottomLeft = x < 8 && y >= size - 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      hash ^= (x * 31 + y * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      cells[y * size + x] = (hash & 1) === 1;
    }
  }
  return cells;
}

export const ReceiptPreviewCard: React.FC<ReceiptPreviewCardProps> = ({
  settings,
  sale,
  tenderedCash,
}) => {
  const paperWidth = settings?.receipt_paper_width === '58mm' ? '58mm' : '80mm';
  const showLogo = settings?.receipt_show_logo ?? true;
  const showQr = settings?.receipt_show_qr ?? true;
  const showTaxDiscount = settings?.receipt_show_tax_discount ?? true;
  const taxRate = Number(settings?.tax_rate_percent ?? 0);

  const items = sale?.items ?? [
    {
      product_id: 'sample-1',
      name: 'Namuna mahsulot 1',
      barcode: '2000000000011',
      unit: 'dona' as const,
      quantity: 2,
      returned_qty: 0,
      cost_price: 10000,
      sell_price: 15000,
      discount_amount: 0,
      line_total: 30000,
    },
    {
      product_id: 'sample-2',
      name: 'Namuna mahsulot 2',
      barcode: '2000000000028',
      unit: 'kg' as const,
      quantity: 1,
      returned_qty: 0,
      cost_price: 18000,
      sell_price: 25000,
      discount_amount: 5000,
      line_total: 20000,
    },
  ];

  const receiptNumber = sale?.receipt_number ?? 'CHK-NAMUNA-001';
  const createdAt = sale?.created_at ?? new Date().toISOString();
  const operatorName = sale?.operator_name ?? (settings?.active_operator_name || 'Kassir');
  const subtotalAmount = sale?.subtotal_amount ?? 55000;
  const discountTotal = sale?.discount_total ?? 5000;
  const totalAmount = sale?.total_amount ?? 50000;
  const taxAmount =
    taxRate > 0 ? roundMoney((totalAmount * taxRate) / (100 + taxRate)) : 0;

  const qrModules = buildQrModules(
    `${receiptNumber}|${totalAmount}|${settings?.store_tin || settings?.store_name || 'SavdoFlow'}`
  );

  const methodLabel =
    sale?.payment_method === 'KARTA'
      ? 'Plastik karta'
      : sale?.payment_method === 'NASIYA'
        ? 'Nasiya (Qarz)'
        : 'Naqd pul';

  return (
    <div
      style={{ maxWidth: paperWidth === '58mm' ? '220px' : '300px' }}
      className="mx-auto w-full bg-white p-4 rounded-lg shadow border border-slate-200 font-mono text-[11px] text-slate-900 space-y-2"
    >
      <div className="text-center border-b border-dashed border-slate-300 pb-2 space-y-1">
        {showLogo && (
          <div className="w-9 h-9 rounded-lg bg-slate-900 text-white font-black text-sm flex items-center justify-center mx-auto mb-1">
            SF
          </div>
        )}
        <div className="text-sm font-bold uppercase break-words">
          {settings?.store_name?.trim() || "Do'kon nomi"}
        </div>
        {settings?.store_address?.trim() && (
          <div className="text-[10px] break-words">{settings.store_address}</div>
        )}
        {settings?.store_phone?.trim() && (
          <div className="text-[10px]">Tel: {settings.store_phone}</div>
        )}
        {settings?.store_tin?.trim() && (
          <div className="text-[10px]">STIR (INN): {settings.store_tin}</div>
        )}
      </div>

      <div className="space-y-0.5 border-b border-dashed border-slate-300 pb-2 text-[10px]">
        <div className="flex justify-between gap-2">
          <span>Chek:</span>
          <span className="font-bold">{receiptNumber}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Sana:</span>
          <span>{formatDateTime(createdAt)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Kassir:</span>
          <span className="truncate">{operatorName}</span>
        </div>
        {sale?.customer_name && (
          <div className="flex justify-between gap-2">
            <span>Mijoz:</span>
            <span className="font-semibold truncate">{sale.customer_name}</span>
          </div>
        )}
      </div>

      <div className="space-y-1.5 border-b border-dashed border-slate-300 pb-2">
        {items.map((item) => (
          <div key={item.product_id}>
            <div className="font-semibold break-words">{item.name}</div>
            <div className="flex justify-between text-[10px] gap-1">
              <span>
                {formatNumber(item.quantity)} {item.unit} × {formatUZS(item.sell_price)}
              </span>
              <span className="font-semibold shrink-0">{formatUZS(item.line_total)}</span>
            </div>
            {showTaxDiscount && item.discount_amount > 0 && (
              <div className="text-[9px] text-slate-500">
                Chegirma: -{formatUZS(item.discount_amount)}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="space-y-1">
        {showTaxDiscount && discountTotal > 0 && (
          <>
            <div className="flex justify-between text-[10px]">
              <span>Jami (chegirmasiz):</span>
              <span>{formatUZS(subtotalAmount)}</span>
            </div>
            <div className="flex justify-between text-[10px]">
              <span>Chegirma:</span>
              <span>-{formatUZS(discountTotal)}</span>
            </div>
          </>
        )}
        {showTaxDiscount && taxRate > 0 && (
          <div className="flex justify-between text-[10px]">
            <span>QQS ({taxRate}%):</span>
            <span>{formatUZS(taxAmount)}</span>
          </div>
        )}
        <div className="flex justify-between text-xs font-bold pt-1">
          <span>TO'LOV JAMI:</span>
          <span>{formatUZS(totalAmount)}</span>
        </div>
        <div className="flex justify-between text-[10px]">
          <span>To'lov turi:</span>
          <span className="font-semibold">{methodLabel}</span>
        </div>
        {sale?.payment_method === 'NAQD' &&
          tenderedCash !== undefined &&
          tenderedCash >= sale.total_amount && (
            <>
              <div className="flex justify-between text-[10px]">
                <span>Berildi:</span>
                <span>{formatUZS(tenderedCash)}</span>
              </div>
              <div className="flex justify-between text-[10px] font-bold">
                <span>Qaytim:</span>
                <span>{formatUZS(tenderedCash - sale.total_amount)}</span>
              </div>
            </>
          )}
        {sale?.payment_method === 'NASIYA' && (
          <>
            {sale.paid_amount > 0 && (
              <div className="flex justify-between text-[10px]">
                <span>Oldindan to'lov:</span>
                <span>{formatUZS(sale.paid_amount)}</span>
              </div>
            )}
            <div className="flex justify-between text-[10px] font-bold">
              <span>Qarzga yozildi:</span>
              <span>{formatUZS(sale.debt_amount)}</span>
            </div>
          </>
        )}
      </div>

      {showQr && (
        <div className="pt-2 border-t border-dashed border-slate-300 flex flex-col items-center gap-1">
          <svg
            viewBox="0 0 21 21"
            className="w-16 h-16 text-slate-900"
            shapeRendering="crispEdges"
          >
            <rect width="21" height="21" fill="white" />
            {qrModules.map((on, idx) =>
              on ? (
                <rect
                  key={idx}
                  x={idx % 21}
                  y={Math.floor(idx / 21)}
                  width="1"
                  height="1"
                  fill="currentColor"
                />
              ) : null
            )}
          </svg>
          <span className="text-[9px] text-slate-500">{receiptNumber}</span>
        </div>
      )}

      {settings?.receipt_footer?.trim() && (
        <div className="text-center text-[10px] border-t border-dashed border-slate-300 pt-2 break-words">
          {settings.receipt_footer}
        </div>
      )}
    </div>
  );
};
