import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, LogIn, RefreshCw, ShieldAlert, User as UserIcon } from 'lucide-react';
import { useI18n } from '../i18n/translations';
import { isSupabaseReady } from '../lib/supabase';
import { syncNow } from '../services/syncEngine';
import type { AppLanguage, User } from '../types/models';
import { authenticateUser } from '../utils/ledger';
import { useToast } from './Toast';

interface AuthGateProps {
  storeName: string;
  onLogin: (user: User) => void;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;

export const AuthGate: React.FC<AuthGateProps> = ({ storeName, onLogin }) => {
  const { lang, setLang, t } = useI18n();
  const { showToast } = useToast();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const t = setTimeout(() => setLockSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [lockSeconds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockSeconds > 0) return;
    setError(null);
    setLoading(true);
    try {
      const user = await authenticateUser(username, password);
      setFailedCount(0);
      showToast(`Xush kelibsiz, ${user.full_name}!`, 'success');
      onLogin(user);
    } catch (err) {
      const nextFailed = failedCount + 1;
      setFailedCount(nextFailed);
      if (nextFailed >= MAX_FAILED_ATTEMPTS) {
        setLockSeconds(LOCKOUT_SECONDS);
        setFailedCount(0);
        setError(
          `Juda ko'p noto'g'ri urinish. Xavfsizlik uchun ${LOCKOUT_SECONDS} soniya kuting.`
        );
      } else {
        setError(err instanceof Error ? err.message : 'Kirishda xatolik yuz berdi');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSyncBeforeLogin = async () => {
    setSyncing(true);
    setError(null);
    try {
      const res = await syncNow();
      if (res.error) {
        showToast(res.error, 'error');
      } else {
        showToast(`Sinxronlandi (${res.pulled} ta yangilanish olindi)`, 'success');
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-slate-50 to-emerald-50/40 flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-slate-900 px-6 py-7 text-white text-center space-y-2 relative">
          <div className="flex justify-center gap-1 mb-2">
            {(['uz', 'ru', 'en'] as AppLanguage[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase transition ${
                  lang === code
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {code}
              </button>
            ))}
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-500 text-slate-950 font-black flex items-center justify-center text-xl mx-auto shadow-lg shadow-emerald-500/20">
            SF
          </div>
          <h1 className="text-lg font-bold tracking-tight">{storeName || t('appName')}</h1>
          <p className="text-xs text-slate-300">{t('loginTitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              {t('loginLabel')}
            </label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoFocus
                autoComplete="username"
                disabled={lockSeconds > 0}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t('loginLabel')}
                className="w-full min-h-[46px] rounded-xl border border-slate-300 pl-9 pr-3 text-base focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              {t('passwordLabel')}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                disabled={lockSeconds > 0}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('passwordLabel')}
                className="w-full min-h-[46px] rounded-xl border border-slate-300 pl-9 pr-10 text-base focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                aria-label="Parolni ko'rsatish"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-700 font-medium flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || lockSeconds > 0}
            className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold text-base hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm transition"
          >
            <LogIn className="w-5 h-5" />
            {lockSeconds > 0
              ? `Kutib turing (${lockSeconds}s)`
              : loading
                ? t('checking')
                : t('loginBtn')}
          </button>

          {isSupabaseReady() && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncBeforeLogin()}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 flex items-center justify-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? t('syncingQueue') : t('syncUsersBtn')}
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
