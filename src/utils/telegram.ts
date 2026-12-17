import type { CustomerDebt, ReturnRecord, Sale } from '../types/models';
import { formatDateTime, formatNumber, formatUZS, isTodayISO, roundMoney } from './formatters';

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  autoSendOnShiftClose: boolean;
}

const TELEGRAM_CFG_KEY = 'savdoflow_telegram_cfg_v1';

const DEFAULT_TELEGRAM_CONFIG: TelegramConfig = {
  botToken: (import.meta.env.VITE_TELEGRAM_BOT_TOKEN ?? '').trim(),
  chatId: (import.meta.env.VITE_TELEGRAM_CHAT_ID ?? '').trim(),
  autoSendOnShiftClose: true,
};

export function getTelegramConfig(): TelegramConfig {
  try {
    const raw = localStorage.getItem(TELEGRAM_CFG_KEY);
    if (!raw) {
      return { ...DEFAULT_TELEGRAM_CONFIG };
    }
    const parsed = JSON.parse(raw) as Partial<TelegramConfig>;
    return {
      botToken:
        typeof parsed.botToken === 'string' && parsed.botToken.trim()
          ? parsed.botToken.trim()
          : DEFAULT_TELEGRAM_CONFIG.botToken,
      chatId:
        typeof parsed.chatId === 'string' && parsed.chatId.trim()
          ? parsed.chatId.trim()
          : DEFAULT_TELEGRAM_CONFIG.chatId,
      autoSendOnShiftClose:
        typeof parsed.autoSendOnShiftClose === 'boolean'
          ? parsed.autoSendOnShiftClose
          : DEFAULT_TELEGRAM_CONFIG.autoSendOnShiftClose,
    };
  } catch {
    return { ...DEFAULT_TELEGRAM_CONFIG };
  }
}

export function saveTelegramConfig(cfg: TelegramConfig): void {
  const clean: TelegramConfig = {
    botToken: cfg.botToken.trim(),
    chatId: cfg.chatId.trim(),
    autoSendOnShiftClose: Boolean(cfg.autoSendOnShiftClose),
  };
  localStorage.setItem(TELEGRAM_CFG_KEY, JSON.stringify(clean));
}

export function isTelegramConfigured(cfg?: TelegramConfig): boolean {
  const c = cfg ?? getTelegramConfig();
  return Boolean(c.botToken.trim() && c.chatId.trim());
}

export async function sendTelegramMessage(
  text: string,
  overrideCfg?: TelegramConfig
): Promise<{ ok: boolean; error?: string }> {
  const cfg = overrideCfg ?? getTelegramConfig();
  const token = cfg.botToken.trim();
  const chatId = cfg.chatId.trim();

  if (!token || !chatId) {
    return {
      ok: false,
      error: "Telegram Bot Token va Chat ID kiritilmagan (Sozlamalar → Telegram Bot)",
    };
  }

  try {
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
      }),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; description?: string }
      | null;

    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.description || `Telegram xatoligi (${res.status})`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Tarmoq xatoligi: ${err.message}`
          : "Telegram serveriga ulanib bo'lmadi",
    };
  }
}

export function buildDailyReportText(params: {
  storeName: string;
  sales: Sale[];
  returns: ReturnRecord[];
  debtors: CustomerDebt[];
  generatedBy?: string;
}): string {
  const todaySales = params.sales.filter((s) => isTodayISO(s.created_at));
  const todayReturns = params.returns.filter((r) => isTodayISO(r.created_at));
  const saleLookup = new Map(params.sales.map((s) => [s.id, s]));

  let cashTotal = 0;
  let cardTotal = 0;
  let nasiyaTotal = 0;
  let grossTotal = 0;
  let grossCost = 0;
  const topMap = new Map<string, { name: string; qty: number; revenue: number }>();

  for (const s of todaySales) {
    grossTotal += s.total_amount;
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
      const prev = topMap.get(item.product_id) ?? {
        name: item.name,
        qty: 0,
        revenue: 0,
      };
      prev.qty += item.quantity;
      prev.revenue += item.line_total;
      topMap.set(item.product_id, prev);
    }
  }

  let returnsTotal = 0;
  let returnedCost = 0;
  for (const r of todayReturns) {
    returnsTotal += r.total_return_amount;
    const origSale = r.original_sale_id ? saleLookup.get(r.original_sale_id) : undefined;
    for (const rItem of r.items) {
      const origItem = origSale?.items.find((i) => i.product_id === rItem.product_id);
      returnedCost += roundMoney((origItem?.cost_price ?? 0) * rItem.quantity);
    }
  }

  const netSales = roundMoney(grossTotal - returnsTotal);
  const netProfit = roundMoney(netSales - (grossCost - returnedCost));
  const totalDebt = roundMoney(
    params.debtors.reduce((sum, d) => sum + Math.max(0, d.total_debt), 0)
  );
  const topProducts = [...topMap.values()]
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  const lines = [
    `KUNLIK HISOBOT — ${params.storeName}`,
    `Vaqt: ${formatDateTime(new Date().toISOString())}`,
    params.generatedBy ? `Yubordi: ${params.generatedBy}` : '',
    `--------------------------------`,
    `Cheklar soni: ${todaySales.length} ta`,
    `Sof savdo: ${formatUZS(netSales)}`,
    `Sof foyda: ${formatUZS(netProfit)}`,
    `Vozvratlar: ${formatUZS(roundMoney(returnsTotal))}`,
    `--------------------------------`,
    `Naqd: ${formatUZS(roundMoney(cashTotal))}`,
    `Karta: ${formatUZS(roundMoney(cardTotal))}`,
    `Nasiya (bugungi): ${formatUZS(roundMoney(nasiyaTotal))}`,
    `Umumiy nasiya qarzi: ${formatUZS(totalDebt)}`,
  ].filter(Boolean);

  if (topProducts.length > 0) {
    lines.push(`--------------------------------`);
    lines.push(`Top tovarlar:`);
    topProducts.forEach((p, idx) => {
      lines.push(`${idx + 1}. ${p.name} — ${formatNumber(p.qty)} ta (${formatUZS(roundMoney(p.revenue))})`);
    });
  }

  return lines.join('\n');
}
