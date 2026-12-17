import React, { useState } from 'react';
import { CloudDownload, Eye, EyeOff, Lock, Rocket, Store, UserCheck } from 'lucide-react';
import { useI18n } from '../i18n/translations';
import { isSupabaseReady } from '../lib/supabase';
import { syncNow } from '../services/syncEngine';
import type { AppLanguage, User } from '../types/models';
import { initializeSystem } from '../utils/ledger';
import { useToast } from './Toast';

interface SetupWizardProps {
  onComplete: (user: User) => void;
  onBackToLogin?: () => void;
}

export const SetupWizard: React.FC<SetupWizardProps> = ({ onComplete, onBackToLogin }) => {
  const { lang, setLang, t } = useI18n();
  const { showToast } = useToast();

  const [storeName, setStoreName] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [openingCash, setOpeningCash] = useState('0');

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pulling, setPulling] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 4) {
      setError("Parol kamida 4 ta belgidan iborat bo'lishi kerak");
      return;
    }
    if (password !== confirmPassword) {
      setError('Parollar bir-biriga mos kelmadi');
      return;
    }

    setSubmitting(true);
    try {
      const { user } = await initializeSystem({
        storeName,
        storePhone,
        storeAddress,
        ownerFullName: fullName,
        ownerUsername: username,
        ownerPassword: password,
        openingCash: Number(openingCash) || 0,
      });
      showToast("Do'kon muvaffaqiyatli ishga tushirildi!", 'success');
      onComplete(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xatolik yuz berdi');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloudRestore = async () => {
    setPulling(true);
    setError(null);
    try {
      const res = await syncNow();
      if (res.error) {
        setError(res.error);
      } else if (res.pulled === 0) {
        setError("Bulut bazasida hali ma'lumotlar topilmadi. Yangi do'kon yarating.");
      } else {
        showToast("Ma'lumotlar bulutdan yuklandi! Endi tizimga kiring.", 'success');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulut bilan ulanishda xatolik');
    } finally {
      setPulling(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-3xl bg-white shadow-xl border border-slate-200 overflow-hidden">
        <div className="bg-slate-900 px-6 py-5 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500 text-slate-950 font-black flex items-center justify-center text-lg">
              SF
            </div>
            <div>
              <h1 className="text-lg font-bold">{t('setupTitle')}</h1>
              <p className="text-xs text-slate-300">{t('setupSubtitle')}</p>
            </div>
          </div>
          <div className="flex gap-1">
            {(['uz', 'ru', 'en'] as AppLanguage[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold uppercase ${
                  lang === code
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {code}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {isSupabaseReady() && (
            <div className="rounded-2xl bg-blue-50 border border-blue-200 p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-blue-900">
                <div className="font-bold">Ikkinchi kassa / qurilma ulayapsizmi?</div>
                <div className="text-blue-700">Mavjud do'konni PostgreSQL bulutidan yuklab olishingiz mumkin.</div>
              </div>
              <button
                type="button"
                disabled={pulling}
                onClick={() => void handleCloudRestore()}
                className="min-h-[40px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1.5 disabled:opacity-50"
              >
                <CloudDownload className="w-4 h-4" />
                {pulling ? 'Yuklanmoqda...' : 'Bulutdan yuklash'}
              </button>
            </div>
          )}

          {/* Store Details */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <Store className="w-4 h-4 text-emerald-600" />
              Do'kon ma'lumotlari
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Do'kon nomi *
              </label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Masalan: Baraka Market"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Telefon</label>
                <input
                  type="tel"
                  value={storePhone}
                  onChange={(e) => setStorePhone(e.target.value)}
                  placeholder="+998 90 ..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Boshlang'ich kassa naqd (so'm)
                </label>
                <input
                  type="number"
                  min={0}
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Manzil</label>
              <input
                type="text"
                value={storeAddress}
                onChange={(e) => setStoreAddress(e.target.value)}
                placeholder="Shahar, tuman, ko'cha"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Owner Account */}
          <div className="space-y-3 pt-3 border-t border-slate-200">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <UserCheck className="w-4 h-4 text-emerald-600" />
              Do'kon Egasi (Administrator) hisobi
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Ism-familiya *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Masalan: Jasur Alimov"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Login *</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.replace(/\s/g, ''))}
                  placeholder="admin"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Parol (kamida 4 belgi) *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={4}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-9 pr-10 text-base focus:border-emerald-500 focus:outline-none"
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
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Parolni tasdiqlash *
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={4}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700 font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold text-base hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
          >
            <Rocket className="w-5 h-5" />
            {submitting ? 'Tizim tayyorlanmoqda...' : "Do'konni ishga tushirish"}
          </button>

          {onBackToLogin && (
            <button
              type="button"
              onClick={onBackToLogin}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition"
            >
              Kirish oynasiga qaytish
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
