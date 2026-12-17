import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import { useI18n } from '../i18n/translations';
import { isSupabaseReady } from '../lib/supabase';
import { syncNow } from '../services/syncEngine';
import type { AppLanguage, User } from '../types/models';
import { authenticateUser, registerUser, resetUserPassword } from '../utils/ledger';
import { useToast } from './Toast';

interface AuthGateProps {
  storeName: string;
  hasUsers?: boolean;
  onOpenSetup?: () => void;
  onLogin: (user: User) => void;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;

export const AuthGate: React.FC<AuthGateProps> = ({
  storeName,
  hasUsers = true,
  onOpenSetup,
  onLogin,
}) => {
  const { lang, setLang, t } = useI18n();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');

  // Login state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Register state
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Forgot password state
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotPhone, setForgotPhone] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = setTimeout(() => setLockSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [lockSeconds]);

  const switchMode = (nextMode: 'login' | 'register' | 'forgot') => {
    setError(null);
    if (nextMode === 'register' && !hasUsers && onOpenSetup) {
      onOpenSetup();
      return;
    }
    if (nextMode === 'forgot' && username.trim()) {
      setForgotUsername(username.trim());
    }
    setMode(nextMode);
  };

  const handleSubmitLogin = async (e: React.FormEvent) => {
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

  const handleSubmitRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (regPassword.length < 4) {
      setError("Parol kamida 4 ta belgidan iborat bo'lishi kerak");
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError('Parollar bir-biriga mos kelmadi');
      return;
    }

    setLoading(true);
    try {
      const user = await registerUser({
        fullName: regFullName,
        username: regUsername,
        phone: regPhone,
        password: regPassword,
      });
      showToast(`Muvaffaqiyatli ro'yxatdan o'tdingiz, ${user.full_name}!`, 'success');
      onLogin(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ro'yxatdan o'tishda xatolik yuz berdi");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (forgotNewPassword.length < 4) {
      setError("Yangi parol kamida 4 ta belgidan iborat bo'lishi kerak");
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setError('Parollar bir-biriga mos kelmadi');
      return;
    }

    setLoading(true);
    try {
      const updated = await resetUserPassword({
        username: forgotUsername,
        phone: forgotPhone,
        newPassword: forgotNewPassword,
      });
      setUsername(updated.username);
      setPassword('');
      setForgotPhone('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setMode('login');
      showToast(`Parol yangilandi! Endi @${updated.username} bilan kiring.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Parolni tiklashda xatolik yuz berdi');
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

  const inputClass =
    'w-full min-h-[46px] rounded-xl border border-slate-200 bg-slate-50/70 text-slate-900 placeholder:text-slate-400 text-base focus:bg-white focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 focus:outline-none disabled:bg-slate-100';

  const subtitleText =
    mode === 'login'
      ? t('loginTitle')
      : mode === 'register'
        ? 'Yangi xodim hisobini yaratish'
        : 'Parolni tiklash';

  return (
    <div className="sf-auth-bg min-h-screen flex items-center justify-center p-4 sm:p-6">
      <div className="sf-page-enter w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-[28px] overflow-hidden shadow-[0_25px_70px_-15px_rgba(0,0,0,0.55)] border border-white/10">
        {/* Left Brand Showcase (Desktop) */}
        <div className="hidden lg:flex lg:col-span-5 flex-col justify-between p-9 bg-gradient-to-br from-slate-900/95 via-slate-900/90 to-emerald-950/95 text-white border-r border-white/10">
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-400 to-emerald-600 text-slate-950 font-black flex items-center justify-center text-lg shadow-[0_0_24px_rgba(16,185,129,0.45)]">
                SF
              </div>
              <div>
                <div className="font-extrabold text-lg tracking-tight leading-none">
                  SavdoFlow
                </div>
                <div className="text-[11px] text-emerald-400 font-semibold mt-1 uppercase tracking-wider">
                  POS & Ombor tizimi
                </div>
              </div>
            </div>

            <div className="pt-4 space-y-3">
              <h2 className="text-2xl font-extrabold leading-snug tracking-tight">
                Do'koningiz nazorati bitta tez va qulay oynada
              </h2>
              <p className="text-sm text-slate-300/90 leading-relaxed">
                Oflayn va onlayn rejimda uzluksiz ishlaydigan kassa, ombor qoldig'i, nasiya daftari va Z-hisobotlar tizimi.
              </p>
            </div>

            <div className="space-y-3 pt-2">
              {[
                'Tezkor kassa va shtrix-kod skaneri',
                'Aniq smena va avtomatik Z-hisobot',
                'Nasiya, vozvrat va real vaqtdagi foyda',
              ].map((feature) => (
                <div key={feature} className="flex items-center gap-2.5 text-sm text-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{feature}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-8 border-t border-white/10 flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Ma'lumotlar qurilmangizda va bulutda xavfsiz saqlanadi</span>
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-7 bg-white p-6 sm:p-8 flex flex-col justify-center">
          <div className="flex items-center justify-between gap-2 mb-6">
            <div className="flex items-center gap-2.5 lg:hidden">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 text-slate-950 font-black flex items-center justify-center text-sm shadow-md">
                SF
              </div>
              <span className="font-bold text-slate-900">{storeName || t('appName')}</span>
            </div>
            <div className="hidden lg:block">
              <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
                {storeName || t('appName')}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">{subtitleText}</p>
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              {(['uz', 'ru', 'en'] as AppLanguage[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase ${
                    lang === code
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>

          {/* Kirish / Ro'yxatdan o'tish pill tabs */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 rounded-2xl bg-slate-100 p-1.5 gap-1 mb-6">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`min-h-[42px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                Kirish
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`min-h-[42px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                  mode === 'register'
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Ro'yxatdan o'tish
              </button>
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleSubmitLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {t('loginLabel')}
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    disabled={lockSeconds > 0}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Masalan: admin"
                    className={`${inputClass} pl-10 pr-3.5`}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    {t('passwordLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
                  >
                    Parol esdan chiqdimi?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    disabled={lockSeconds > 0}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className={`${inputClass} pl-10 pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1.5 rounded-lg"
                    aria-label="Parolni ko'rsatish"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700 font-medium flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || lockSeconds > 0}
                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-base hover:from-emerald-700 hover:to-teal-700 active:scale-[0.99] disabled:opacity-50 flex items-center justify-center gap-2 shadow-[0_10px_24px_-8px_rgba(5,150,105,0.55)]"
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

              {!hasUsers && onOpenSetup && (
                <button
                  type="button"
                  onClick={onOpenSetup}
                  className="w-full min-h-[44px] rounded-xl border border-emerald-200 bg-emerald-50/80 text-xs font-bold text-emerald-800 hover:bg-emerald-100 flex items-center justify-center gap-1.5"
                >
                  <Store className="w-4 h-4" />
                  Yangi do'kon ochish va ro'yxatdan o'tish
                </button>
              )}
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleSubmitRegister} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ism-familiya *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    placeholder="Jasur Alimov"
                    className={`${inputClass} px-3.5`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Login *
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value.replace(/\s/g, ''))}
                      placeholder="jasur01"
                      className={`${inputClass} pl-9 pr-3`}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Telefon (parolni tiklash uchun tavsiya etiladi)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="+998 90 ..."
                    className={`${inputClass} pl-10 pr-3.5`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parol (kamida 4 belgi) *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showRegPassword ? 'text' : 'password'}
                      required
                      minLength={4}
                      autoComplete="new-password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="••••"
                      className={`${inputClass} pl-9 pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                      aria-label="Parolni ko'rsatish"
                    >
                      {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tasdiqlash *
                  </label>
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    required
                    minLength={4}
                    autoComplete="new-password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder="••••"
                    className={`${inputClass} px-3.5`}
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Yangi hisob kassir huquqi bilan yaratiladi. Do'kon egasi huquqlarni Xodimlar bo'limidan o'zgartirishi mumkin.
              </p>

              {error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700 font-medium flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-base hover:from-emerald-700 hover:to-teal-700 active:scale-[0.99] disabled:opacity-50 flex items-center justify-center gap-2 shadow-[0_10px_24px_-8px_rgba(5,150,105,0.55)]"
              >
                <UserPlus className="w-5 h-5" />
                {loading ? "Ro'yxatdan o'tkazilmoqda..." : "Ro'yxatdan o'tish"}
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleSubmitForgot} className="space-y-4">
              <div className="flex items-center gap-3 pb-2 border-b border-slate-100">
                <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </span>
                <div>
                  <h2 className="font-bold text-slate-900 text-base">Parolni tiklash</h2>
                  <p className="text-xs text-slate-500">
                    Loginingizni kiriting va yangi parol o'rnating
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Login *
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    value={forgotUsername}
                    onChange={(e) => setForgotUsername(e.target.value.replace(/\s/g, ''))}
                    placeholder="Masalan: admin"
                    className={`${inputClass} pl-10 pr-3.5`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Telefon raqam (hisobda saqlangan bo'lsa majburiy)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={forgotPhone}
                    onChange={(e) => setForgotPhone(e.target.value)}
                    placeholder="+998 90 ..."
                    className={`${inputClass} pl-10 pr-3.5`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Yangi parol *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showForgotPassword ? 'text' : 'password'}
                      required
                      minLength={4}
                      autoComplete="new-password"
                      value={forgotNewPassword}
                      onChange={(e) => setForgotNewPassword(e.target.value)}
                      placeholder="••••"
                      className={`${inputClass} pl-9 pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowForgotPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                      aria-label="Parolni ko'rsatish"
                    >
                      {showForgotPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tasdiqlash *
                  </label>
                  <input
                    type={showForgotPassword ? 'text' : 'password'}
                    required
                    minLength={4}
                    autoComplete="new-password"
                    value={forgotConfirmPassword}
                    onChange={(e) => setForgotConfirmPassword(e.target.value)}
                    placeholder="••••"
                    className={`${inputClass} px-3.5`}
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Parol yangilangani haqida xavfsizlik jurnaliga (audit log) yozib qo'yiladi.
              </p>

              {error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700 font-medium flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-base hover:from-emerald-700 hover:to-teal-700 active:scale-[0.99] disabled:opacity-50 flex items-center justify-center gap-2 shadow-[0_10px_24px_-8px_rgba(5,150,105,0.55)]"
              >
                <KeyRound className="w-5 h-5" />
                {loading ? 'Tiklanmoqda...' : 'Parolni tiklash'}
              </button>

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                Kirish oynasiga qaytish
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
