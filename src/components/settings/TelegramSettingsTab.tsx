import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Info, Save, Send, Sparkles } from 'lucide-react';
import { db } from '../../db/db';
import type { AppSettings } from '../../types/models';
import {
  buildDailyReportText,
  getTelegramConfig,
  saveTelegramConfig,
  sendTelegramMessage,
} from '../../utils/telegram';
import { useToast } from '../Toast';

interface TelegramSettingsTabProps {
  settings?: AppSettings | null;
  operatorName: string;
}

export const TelegramSettingsTab: React.FC<TelegramSettingsTabProps> = ({
  settings,
  operatorName,
}) => {
  const { showToast } = useToast();
  const initialCfg = getTelegramConfig();

  const [botToken, setBotToken] = useState(initialCfg.botToken);
  const [chatId, setChatId] = useState(initialCfg.chatId);
  const [autoSendOnShiftClose, setAutoSendOnShiftClose] = useState(
    initialCfg.autoSendOnShiftClose
  );
  const [testing, setTesting] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);

  const sales = useLiveQuery(() => db.sales.toArray(), []) ?? [];
  const returns = useLiveQuery(() => db.returns.toArray(), []) ?? [];
  const debtors = useLiveQuery(() => db.customers_debts.toArray(), []) ?? [];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveTelegramConfig({ botToken, chatId, autoSendOnShiftClose });
    showToast('Telegram bot sozlamalari saqlandi!', 'success');
  };

  const handleSendTest = async () => {
    saveTelegramConfig({ botToken, chatId, autoSendOnShiftClose });
    setTesting(true);
    try {
      const storeName = settings?.store_name ?? 'SavdoFlow';
      const res = await sendTelegramMessage(
        `✅ SavdoFlow Telegram bot ulandi!\nDo'kon: ${storeName}\nYubordi: ${operatorName}`,
        { botToken, chatId, autoSendOnShiftClose }
      );
      if (res.ok) {
        showToast('Test xabar Telegramga yuborildi!', 'success');
      } else {
        showToast(res.error || 'Yuborishda xatolik', 'error');
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSendDailyReport = async () => {
    saveTelegramConfig({ botToken, chatId, autoSendOnShiftClose });
    setSendingReport(true);
    try {
      const report = buildDailyReportText({
        storeName: settings?.store_name ?? 'SavdoFlow',
        sales,
        returns,
        debtors,
        generatedBy: operatorName,
      });
      const res = await sendTelegramMessage(report, {
        botToken,
        chatId,
        autoSendOnShiftClose,
      });
      if (res.ok) {
        showToast('Bugungi hisobot Telegramga yuborildi!', 'success');
      } else {
        showToast(res.error || 'Hisobotni yuborishda xatolik', 'error');
      }
    } finally {
      setSendingReport(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleSave}
        className="lg:col-span-7 sf-surface rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
          <span className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <Send className="w-5 h-5" />
          </span>
          <div>
            <h2 className="font-bold text-slate-900 text-base">Telegram Bot integratsiyasi</h2>
            <p className="text-xs text-slate-500">
              Kunlik savdo hisoboti va Z-hisobotlarni Telegramga avtomatik yuborish
            </p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Bot Token
          </label>
          <input
            type="text"
            value={botToken}
            onChange={(e) => setBotToken(e.target.value)}
            placeholder="123456789:ABCdefGHIjklMNO..."
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm font-mono focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Chat ID (shaxsiy yoki guruh ID)
          </label>
          <input
            type="text"
            value={chatId}
            onChange={(e) => setChatId(e.target.value)}
            placeholder="Masalan: 123456789 yoki -100..."
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm font-mono focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 focus:outline-none"
          />
        </div>

        <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={autoSendOnShiftClose}
            onChange={(e) => setAutoSendOnShiftClose(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
          />
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Smena yopilganda Z-hisobotni avtomatik yuborish
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Har safar smena yopilganda natija va kunlik savdo Telegram botga yuboriladi.
            </div>
          </div>
        </label>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center gap-2 hover:bg-slate-800"
          >
            <Save className="w-4 h-4" />
            Saqlash
          </button>

          <button
            type="button"
            disabled={testing}
            onClick={() => void handleSendTest()}
            className="min-h-[44px] px-4 rounded-xl border border-sky-200 bg-sky-50 text-sky-800 text-sm font-semibold flex items-center gap-2 hover:bg-sky-100 disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            {testing ? 'Yuborilmoqda...' : 'Test xabar'}
          </button>

          <button
            type="button"
            disabled={sendingReport}
            onClick={() => void handleSendDailyReport()}
            className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            {sendingReport ? 'Yuborilmoqda...' : 'Bugungi hisobotni yuborish'}
          </button>
        </div>
      </form>

      <div className="lg:col-span-5 sf-surface rounded-2xl p-5 space-y-3 h-fit">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Info className="w-4 h-4 text-sky-600" />
          Qanday sozlanadi?
        </div>
        <ol className="list-decimal list-inside space-y-2 text-sm text-slate-600 leading-relaxed">
          <li>
            Telegramda <span className="font-mono font-semibold text-slate-800">@BotFather</span> ga kiring va{' '}
            <span className="font-mono font-semibold text-slate-800">/newbot</span> buyrug'i bilan bot yarating.
          </li>
          <li>
            Berilgan <strong>Bot Token</strong> ni chapdagi maydonga joylashtiring.
          </li>
          <li>
            Yangi yaratilgan botga kirib <strong>/start</strong> tugmasini bosing.
          </li>
          <li>
            O'zingizning Chat ID ingizni <span className="font-mono font-semibold text-slate-800">@userinfobot</span> dan olib yozing (yoki guruhga botni admin qilib guruh ID sini kiriting).
          </li>
          <li>
            <strong>Test xabar</strong> tugmasi bilan ulanganini tekshiring.
          </li>
        </ol>
      </div>
    </div>
  );
};
