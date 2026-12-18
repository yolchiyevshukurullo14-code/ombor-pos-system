import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Pencil,
  RotateCcw,
  ScanBarcode,
  Settings,
  ShieldCheck,
  ShoppingCart,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { db, ensureDbReady } from './db/db';
import { I18nProvider, useI18n } from './i18n/translations';
import { isSupabaseReady } from './lib/supabase';
import { syncNow } from './services/syncEngine';
import type { AppLanguage, AppSettings, PageRoute, Product, User } from './types/models';
import { decodeProtectedBlob, encodeProtectedBlob } from './utils/auth';
import { formatNumber, formatUZS } from './utils/formatters';
import { authenticateUser, computeStockMap, ensureDefaultAdminAccount } from './utils/ledger';
import { ROLE_LABELS, canAccessPage, getEffectivePermissions } from './utils/rbac';
import { ToastProvider, useToast } from './components/Toast';
import { SetupWizard } from './components/SetupWizard';
import { AuthGate } from './components/AuthGate';
import { ProfileModal } from './components/ProfileModal';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { DashboardPage } from './pages/DashboardPage';
import { PosPage } from './pages/PosPage';
import { InventoryPage } from './pages/InventoryPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { DebtsPage } from './pages/DebtsPage';
import { ReturnsPage } from './pages/ReturnsPage';
import { ShiftPage } from './pages/ShiftPage';
import { SettingsAuditPage } from './pages/SettingsAuditPage';

const SESSION_STORAGE_KEY = 'savdoflow_session_v2';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function readStoredUserId(): string | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY) ?? sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const decoded = decodeProtectedBlob(raw);
    if (!decoded) return null;
    const parsed = JSON.parse(decoded) as { uid?: string; ts?: number };
    if (!parsed.uid) return null;
    if (parsed.ts && Date.now() - parsed.ts > SESSION_TTL_MS) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
}

function getDefaultPage(user: User): PageRoute {
  if (user.role === 'OWNER') return 'dashboard';
  const perms = getEffectivePermissions(user);
  if (perms.includes('pos')) return 'pos';
  if (perms.includes('inventory_view') || perms.includes('inventory_manage')) return 'inventory';
  if (perms.includes('debts')) return 'debts';
  if (perms.includes('returns')) return 'returns';
  if (perms.includes('shift')) return 'shift';
  return 'pos';
}

const AppShell: React.FC = () => {
  const { lang, setLang, t } = useI18n();
  const { showToast } = useToast();

  const [dbReady, setDbReady] = useState(false);
  const [sessionUserId, setSessionUserId] = useState<string | null>(() => readStoredUserId());
  const [showSetup, setShowSetup] = useState(false);
  const [page, setPage] = useState<PageRoute>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [adminSwitchOpen, setAdminSwitchOpen] = useState(false);
  const [adminLogin, setAdminLogin] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSwitching, setAdminSwitching] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [readAlertKeys, setReadAlertKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('savdoflow_read_alerts_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [quickScannerOpen, setQuickScannerOpen] = useState(false);
  const [scannedResult, setScannedResult] = useState<{
    code: string;
    product: Product | null;
  } | null>(null);
  const [serverCfgVersion, setServerCfgVersion] = useState(0);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    void ensureDbReady()
      .then(() => ensureDefaultAdminAccount())
      .finally(() => setDbReady(true));
  }, []);

  const users = useLiveQuery(() => (dbReady ? db.users.toArray() : []), [dbReady]);
  const settings = useLiveQuery(() => (dbReady ? db.app_settings.get('default') : undefined), [dbReady]);
  const products = useLiveQuery(() => (dbReady ? db.products.toArray() : []), [dbReady]) ?? [];
  const movements = useLiveQuery(() => (dbReady ? db.stock_movements.toArray() : []), [dbReady]) ?? [];

  const stockMap = useMemo(() => computeStockMap(movements), [movements]);

  const cloudConfigured = useMemo(() => {
    void serverCfgVersion;
    return isSupabaseReady();
  }, [serverCfgVersion]);

  const sessionUser = useMemo<User | null>(() => {
    if (!users || !sessionUserId) return null;
    const found = users.find((u) => u.id === sessionUserId && u.is_active);
    return found ?? null;
  }, [users, sessionUserId]);

  const activePermissions = useMemo(
    () => (sessionUser ? getEffectivePermissions(sessionUser) : []),
    [sessionUser]
  );

  const handleSetSessionUser = useCallback((user: User | null) => {
    try {
      if (user) {
        const blob = encodeProtectedBlob(JSON.stringify({ uid: user.id, ts: Date.now() }));
        localStorage.setItem(SESSION_STORAGE_KEY, blob);
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
      } else {
        localStorage.removeItem(SESSION_STORAGE_KEY);
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
    setSessionUserId(user ? user.id : null);
  }, []);

  const runCloudSync = useCallback(
    async () => {
      if (!isSupabaseReady() || !navigator.onLine) {
        return;
      }
      await syncNow();
    },
    []
  );

  useEffect(() => {
    const onOnline = () => {
      void runCloudSync();
    };
    const onBeforeInstall = (e: BeforeInstallPromptEvent) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, [runCloudSync]);

  useEffect(() => {
    if (!sessionUser || !cloudConfigured) return;
    void runCloudSync();
    const timer = setInterval(() => {
      if (navigator.onLine) {
        void runCloudSync();
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [sessionUser, cloudConfigured, runCloudSync]);

  const activeRole = sessionUser?.role ?? 'CASHIER';
  const operatorName = sessionUser?.full_name ?? '';
  const isAdminPanel = activeRole === 'OWNER';

  useEffect(() => {
    if (sessionUser && !canAccessPage(activeRole, page, activePermissions)) {
      setPage(getDefaultPage(sessionUser));
    }
  }, [sessionUser, activeRole, activePermissions, page]);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
      showToast("Ilova o'rnatilmoqda!", 'success');
    }
  };

  const handleLogout = () => {
    handleSetSessionUser(null);
    setProfileOpen(false);
    setMobileMenuOpen(false);
    showToast('Tizimdan chiqildi', 'info');
  };

  const effectiveSettings: AppSettings = settings ?? {
    id: 'default',
    store_id: sessionUser?.store_id ?? '',
    store_name: 'SavdoFlow',
    store_phone: '',
    store_address: '',
    receipt_footer: 'Xaridingiz uchun rahmat!',
    default_min_stock_alert: 5,
    low_stock_notifications_enabled: true,
    allow_zero_stock_sale: false,
    active_operator_name: operatorName,
  };

  const notificationsEnabled = effectiveSettings.low_stock_notifications_enabled ?? true;
  const fallbackMinAlert = effectiveSettings.default_min_stock_alert ?? 5;
  const lowStockProducts = useMemo(() => {
    if (!notificationsEnabled) return [];
    return products
      .filter((p) => {
        if (!p.is_active) return false;
        const st = stockMap.get(p.id) ?? 0;
        const threshold = p.min_stock_alert > 0 ? p.min_stock_alert : fallbackMinAlert;
        return st <= threshold;
      })
      .map((p) => ({ product: p, stock: stockMap.get(p.id) ?? 0 }));
  }, [notificationsEnabled, products, stockMap, fallbackMinAlert]);

  const readAlertKeySet = useMemo(() => new Set(readAlertKeys), [readAlertKeys]);
  const unreadAlertsCount = useMemo(
    () =>
      lowStockProducts.filter(
        ({ product, stock }) => !readAlertKeySet.has(`${product.id}:${stock}`)
      ).length,
    [lowStockProducts, readAlertKeySet]
  );

  const persistReadAlertKeys = useCallback((nextKeys: string[]) => {
    const trimmed = Array.from(new Set(nextKeys)).slice(-300);
    setReadAlertKeys(trimmed);
    try {
      localStorage.setItem('savdoflow_read_alerts_v1', JSON.stringify(trimmed));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const handleMarkAlertRead = useCallback(
    (key: string) => {
      if (readAlertKeySet.has(key)) return;
      persistReadAlertKeys([...readAlertKeys, key]);
    },
    [readAlertKeySet, readAlertKeys, persistReadAlertKeys]
  );

  const handleMarkAllAlertsRead = useCallback(() => {
    const currentKeys = lowStockProducts.map(({ product, stock }) => `${product.id}:${stock}`);
    persistReadAlertKeys([...readAlertKeys, ...currentKeys]);
    showToast("Barcha xabarlar o'qilgan deb belgilandi", 'success');
  }, [lowStockProducts, readAlertKeys, persistReadAlertKeys, showToast]);

  const handleQuickTopbarScan = (code: string) => {
    const clean = code.trim();
    const found = products.find((p) => p.is_active && p.barcode === clean) ?? null;
    setScannedResult({ code: clean, product: found });
  };

  if (!dbReady || users === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-emerald-400 font-extrabold flex items-center justify-center mx-auto animate-pulse">
            SF
          </div>
          <div className="text-sm font-semibold text-slate-600">SavdoFlow yuklanmoqda...</div>
        </div>
      </div>
    );
  }

  if (!sessionUser) {
    if (users.length === 0 && showSetup) {
      return (
        <SetupWizard
          onBackToLogin={() => setShowSetup(false)}
          onComplete={(user) => {
            setShowSetup(false);
            handleSetSessionUser(user);
            setPage(getDefaultPage(user));
          }}
        />
      );
    }
    return (
      <AuthGate
        storeName={settings?.store_name ?? 'SavdoFlow'}
        hasUsers={users.length > 0}
        onOpenSetup={() => setShowSetup(true)}
        onLogin={(user) => {
          setShowSetup(false);
          handleSetSessionUser(user);
          setPage(getDefaultPage(user));
          void runCloudSync();
        }}
      />
    );
  }

  const userInitials = sessionUser.full_name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const navItems: Array<{
    id: PageRoute;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: t('navDashboard'), icon: LayoutDashboard },
    { id: 'inventory', label: t('navInventory'), icon: Package },
    { id: 'pos', label: t('navPos'), icon: ShoppingCart },
    { id: 'employees', label: t('navEmployees'), icon: Users },
    { id: 'debts', label: t('navDebts'), icon: UserCheck },
    { id: 'returns', label: t('navReturns'), icon: RotateCcw },
    { id: 'shift', label: t('navShift'), icon: Clock },
    { id: 'settings', label: t('navSettings'), icon: Settings },
  ];

  const visibleNavItems = navItems.filter((item) =>
    canAccessPage(activeRole, item.id, activePermissions)
  );

  const mobileBottomItems = visibleNavItems.slice(0, 4);

  return (
    <div className="no-print sf-app-bg min-h-screen flex text-slate-900">
      {/* Separate Admin Sidebar vs Worker Sidebar */}
      <aside
        className={`hidden md:flex flex-col text-slate-100 transition-all duration-200 shrink-0 sticky top-0 h-screen shadow-[4px_0_24px_-12px_rgba(15,23,42,0.35)] ${
          isAdminPanel
            ? 'bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950'
            : 'bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900'
        } ${sidebarCollapsed ? 'w-[76px]' : 'w-64'}`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl font-black flex items-center justify-center shrink-0 shadow-sm ${
                  isAdminPanel
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-blue-500 text-white'
                }`}
              >
                SF
              </div>
              <div className="min-w-0">
                <div className="font-bold text-sm leading-tight truncate">
                  {t('appName')}
                </div>
                <div
                  className={`text-[11px] font-semibold truncate ${
                    isAdminPanel ? 'text-emerald-400' : 'text-blue-300'
                  }`}
                >
                  {isAdminPanel ? t('adminPanel') : t('workerPanel')}
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-300 hover:text-white mx-auto"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-5 h-5" />
            ) : (
              <ChevronLeft className="w-5 h-5" />
            )}
          </button>
        </div>

        <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPage(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition ${
                  active
                    ? isAdminPanel
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                } ${sidebarCollapsed ? 'justify-center' : ''}`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-2">
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className={`w-full rounded-xl bg-white/10 hover:bg-white/15 p-2 flex items-center gap-2.5 text-left transition ${
              sidebarCollapsed ? 'justify-center' : ''
            }`}
          >
            {sessionUser.avatar_url ? (
              <img
                src={sessionUser.avatar_url}
                alt={sessionUser.full_name}
                className="w-9 h-9 rounded-lg object-cover shrink-0 border border-white/20"
              />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold text-xs flex items-center justify-center shrink-0">
                {userInitials || 'SF'}
              </div>
            )}
            {!sidebarCollapsed && (
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-white truncate">{sessionUser.full_name}</div>
                <div className="text-[11px] text-slate-300 truncate">
                  {ROLE_LABELS[activeRole]} · {t('profile')}
                </div>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            title={sidebarCollapsed ? "Profilni o'zgartirish" : undefined}
            className="w-full min-h-[38px] px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-emerald-500/25 transition"
          >
            <Pencil className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Profilni o'zgartirish</span>}
          </button>

          {installPrompt && !sidebarCollapsed && (
            <button
              type="button"
              onClick={() => void handleInstallPwa()}
              className="w-full min-h-[40px] px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-emerald-500/25"
            >
              <Download className="w-4 h-4 shrink-0" />
              {t('installApp')}
            </button>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title={sidebarCollapsed ? t('logout') : undefined}
            className="w-full min-h-[42px] px-3 rounded-xl bg-white/10 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-rose-600 hover:text-white transition"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>{t('logout')}</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white/85 backdrop-blur-md border-b border-slate-200/80 px-3 sm:px-5 flex items-center justify-between gap-2 shadow-[0_1px_12px_-6px_rgba(15,23,42,0.08)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="md:hidden w-9 h-9 rounded-xl bg-slate-900 text-emerald-400 font-black text-sm flex items-center justify-center shrink-0">
              SF
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm sm:text-base text-slate-900 truncate">
                  {effectiveSettings.store_name}
                </span>
                <span
                  className={`hidden sm:inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                    isAdminPanel
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-blue-100 text-blue-800'
                  }`}
                >
                  {isAdminPanel ? t('adminPanel') : t('workerPanel')}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {operatorName} · @{sessionUser.username}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* 3-Language Switcher */}
            <div className="hidden sm:flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              <Globe className="w-3.5 h-3.5 text-slate-400 ml-2 mr-1" />
              {(['uz', 'ru', 'en'] as AppLanguage[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold uppercase transition ${
                    lang === code
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAlertsOpen(true)}
              className="relative min-h-[40px] min-w-[40px] rounded-xl border border-slate-300 bg-white text-slate-700 flex items-center justify-center hover:bg-slate-50"
              title="Ombor zaxira ogohlantirishlari"
            >
              <Bell className="w-4 h-4 text-slate-700" />
              {notificationsEnabled && unreadAlertsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadAlertsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setQuickScannerOpen(true)}
              className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50"
            >
              <ScanBarcode className="w-4 h-4 text-emerald-600" />
              <span className="hidden md:inline">{t('scanner')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (isAdminPanel) {
                  setProfileOpen(true);
                } else {
                  setAdminError(null);
                  setAdminLogin('');
                  setAdminPassword('');
                  setAdminSwitchOpen(true);
                }
              }}
              title={isAdminPanel ? t('profile') : "Admin paneliga o'tish"}
              className={`min-h-[40px] pl-1.5 pr-3 rounded-xl text-xs font-bold flex items-center gap-2 border transition ${
                isAdminPanel
                  ? 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                  : 'bg-blue-50 border-blue-200 text-blue-800 hover:bg-blue-100'
              }`}
            >
              {sessionUser.avatar_url ? (
                <img
                  src={sessionUser.avatar_url}
                  alt={sessionUser.full_name}
                  className="w-7 h-7 rounded-lg object-cover border border-white/20"
                />
              ) : (
                <span className="w-7 h-7 rounded-lg bg-emerald-500/20 flex items-center justify-center">
                  {isAdminPanel ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <UserCheck className="w-4 h-4 text-blue-600" />
                  )}
                </span>
              )}
              <span>{ROLE_LABELS[activeRole]}</span>
            </button>
          </div>
        </header>

        {/* Page Body */}
        <main key={page} className="sf-page-enter flex-1 p-3 sm:p-6 max-w-7xl w-full mx-auto">
          {page === 'dashboard' && (
            <DashboardPage
              role={activeRole}
              operatorName={operatorName}
              settings={effectiveSettings}
              onNavigate={setPage}
            />
          )}
          {page === 'inventory' && (
            <InventoryPage
              role={activeRole}
              permissions={activePermissions}
              operatorName={operatorName}
              defaultMinStock={effectiveSettings.default_min_stock_alert ?? 5}
            />
          )}
          {page === 'pos' && (
            <PosPage
              role={activeRole}
              operatorName={operatorName}
              settings={effectiveSettings}
              onNavigate={setPage}
            />
          )}
          {page === 'employees' && (
            <EmployeesPage role={activeRole} operatorName={operatorName} />
          )}
          {page === 'debts' && <DebtsPage operatorName={operatorName} />}
          {page === 'returns' && (
            <ReturnsPage
              role={activeRole}
              operatorName={operatorName}
              settings={effectiveSettings}
            />
          )}
          {page === 'shift' && (
            <ShiftPage
              role={activeRole}
              operatorName={operatorName}
              settings={effectiveSettings}
            />
          )}
          {page === 'settings' && (
            <SettingsAuditPage
              role={activeRole}
              operatorName={operatorName}
              settings={effectiveSettings}
              onServerConfigChanged={() => setServerCfgVersion((v) => v + 1)}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 h-16 px-1">
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setPage(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                active ? 'text-emerald-600' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-full px-1">{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-500"
        >
          <Menu className="w-5 h-5" />
          <span>{t('menu')}</span>
        </button>
      </nav>

      {/* Mobile Sheet Menu */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-950/60 flex items-end"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl bg-white p-5 space-y-3 shadow-2xl max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="font-bold text-slate-900">{t('extraSections')}</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-1.5 pb-1">
              {(['uz', 'ru', 'en'] as AppLanguage[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`flex-1 min-h-[38px] rounded-xl text-xs font-bold uppercase border ${
                    lang === code
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setProfileOpen(true);
                }}
                className="w-full min-h-[52px] px-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3 text-left"
              >
                {sessionUser.avatar_url ? (
                  <img
                    src={sessionUser.avatar_url}
                    alt={sessionUser.full_name}
                    className="w-9 h-9 rounded-lg object-cover"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-lg bg-slate-900 text-emerald-400 font-bold text-xs flex items-center justify-center">
                    {userInitials || 'SF'}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {sessionUser.full_name}
                  </div>
                  <div className="text-xs text-emerald-700 font-semibold flex items-center gap-1">
                    <Pencil className="w-3 h-3" />
                    Profilni o'zgartirish
                  </div>
                </div>
              </button>

              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setPage(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[46px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold ${
                      page === item.id
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    {item.label}
                  </button>
                );
              })}

              {installPrompt && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleInstallPwa();
                  }}
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-emerald-600 text-white flex items-center justify-center gap-2 text-sm font-semibold"
                >
                  <Download className="w-5 h-5" />
                  {t('installApp')}
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center gap-2 text-sm font-semibold"
              >
                <LogOut className="w-5 h-5" />
                {t('logout')}
              </button>
            </div>
          </div>
        </div>
      )}

      <ProfileModal
        isOpen={profileOpen}
        onClose={() => setProfileOpen(false)}
        user={sessionUser}
        storeName={effectiveSettings.store_name}
        onLogout={handleLogout}
      />

      {adminSwitchOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          onClick={() => setAdminSwitchOpen(false)}
        >
          <div
            className="sf-page-enter w-full max-w-sm rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-slate-900 px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="font-bold text-base">Admin paneliga o'tmoqchimisiz?</h3>
                  <p className="text-[11px] text-slate-300">
                    Login va parolingizni kiriting
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdminSwitchOpen(false)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAdminError(null);
                setAdminSwitching(true);
                try {
                  const authed = await authenticateUser(adminLogin, adminPassword);
                  if (authed.role !== 'OWNER') {
                    setAdminError("Bu hisobda Admin paneliga kirish huquqi yo'q!");
                    return;
                  }
                  handleSetSessionUser(authed);
                  setPage('dashboard');
                  setAdminSwitchOpen(false);
                  setAdminPassword('');
                  showToast("Admin paneliga o'tildi!", 'success');
                } catch (err) {
                  setAdminError(
                    err instanceof Error ? err.message : "Login yoki parol noto'g'ri"
                  );
                } finally {
                  setAdminSwitching(false);
                }
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Login
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={adminLogin}
                  onChange={(e) => setAdminLogin(e.target.value.replace(/\s/g, ''))}
                  placeholder="Login kiriting"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-base focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Parol
                </label>
                <input
                  type="password"
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Parol kiriting"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-base focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 focus:outline-none"
                />
              </div>

              {adminError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 font-medium">
                  {adminError}
                </div>
              )}

              <button
                type="submit"
                disabled={adminSwitching}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-sm hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 shadow-sm"
              >
                {adminSwitching ? 'Tekshirilmoqda...' : "Admin paneliga o'tish"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setAdminSwitchOpen(false);
                  setProfileOpen(true);
                }}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Mening profilimni ochish
              </button>
            </form>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        isOpen={quickScannerOpen}
        onClose={() => setQuickScannerOpen(false)}
        onDetected={handleQuickTopbarScan}
        title={t('scanner')}
      />

      {alertsOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => setAlertsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[82vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-400" />
                <h3 className="font-semibold">
                  Xabarlar {unreadAlertsCount > 0 ? `(${unreadAlertsCount} yangi)` : ''}
                </h3>
              </div>
              <div className="flex items-center gap-1">
                {notificationsEnabled && unreadAlertsCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllAlertsRead}
                    className="min-h-[34px] px-2.5 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 text-xs font-semibold flex items-center gap-1 transition"
                    title="Hammasini o'qilgan deb belgilash"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Hammasini o'qish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAlertsOpen(false)}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-y-auto divide-y divide-slate-100">
              {!notificationsEnabled ? (
                <p className="text-sm text-slate-500 text-center py-6">
                  Bildirishnomalar Sozlamalar bo'limidan o'chirilgan.
                </p>
              ) : lowStockProducts.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">
                  Hozircha kam qolgan mahsulotlar yo'q.
                </p>
              ) : (
                lowStockProducts.map(({ product, stock }) => {
                  const alertKey = `${product.id}:${stock}`;
                  const isUnread = !readAlertKeySet.has(alertKey);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => handleMarkAlertRead(alertKey)}
                      className={`w-full text-left py-2.5 px-2 rounded-xl flex items-center justify-between gap-2 transition ${
                        isUnread ? 'bg-amber-50/70 hover:bg-amber-50' : 'hover:bg-slate-50 opacity-75'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isUnread ? 'bg-rose-500' : 'bg-slate-300'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 truncate">
                            {product.name}
                          </div>
                          <div className="text-xs text-slate-500">{product.category}</div>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                          stock <= 0 ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {formatNumber(stock)} {product.unit}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <div className="p-3 border-t border-slate-200 bg-slate-50 flex flex-wrap gap-2">
              {notificationsEnabled && unreadAlertsCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllAlertsRead}
                  className="w-full min-h-[40px] rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-emerald-100 transition"
                >
                  <CheckCheck className="w-4 h-4" />
                  Hammasini o'qilgan deb belgilash
                </button>
              )}
              <button
                type="button"
                onClick={() => setAlertsOpen(false)}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700"
              >
                {t('close')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAlertsOpen(false);
                  setPage('inventory');
                }}
                className="flex-1 min-h-[42px] rounded-xl bg-emerald-600 text-white text-sm font-semibold"
              >
                Omborga o'tish
              </button>
            </div>
          </div>
        </div>
      )}

      {scannedResult && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <ScanBarcode className="w-5 h-5 text-emerald-400" />
                <h3 className="font-semibold">Skaner natijasi</h3>
              </div>
              <button
                type="button"
                onClick={() => setScannedResult(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {scannedResult.product ? (
                <>
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      {scannedResult.product.barcode}
                    </div>
                    <h4 className="text-lg font-bold text-slate-900 mt-0.5">
                      {scannedResult.product.name}
                    </h4>
                    <div className="text-xs text-slate-500">{scannedResult.product.category}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                      <div className="text-[11px] font-semibold text-emerald-800">Sotish narxi</div>
                      <div className="text-base font-extrabold text-emerald-950 mt-0.5 tabular-nums">
                        {formatUZS(scannedResult.product.sell_price)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                      <div className="text-[11px] font-semibold text-slate-600">Qoldiq</div>
                      <div className="text-base font-extrabold text-slate-900 mt-0.5 tabular-nums">
                        {formatNumber(stockMap.get(scannedResult.product.id) ?? 0)}{' '}
                        {scannedResult.product.unit}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setScannedResult(null);
                        setPage('inventory');
                      }}
                      className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                    >
                      Ombor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScannedResult(null);
                        setPage('pos');
                      }}
                      className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
                    >
                      Kassa
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-center space-y-1.5">
                    <div className="font-mono text-sm font-bold text-slate-800">
                      {scannedResult.code}
                    </div>
                    <p className="text-sm text-slate-600">
                      Ushbu shtrix-kod bo'yicha mahsulot omborda topilmadi.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setScannedResult(null)}
                      className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold"
                    >
                      {t('close')}
                    </button>
                    {isAdminPanel && (
                      <button
                        type="button"
                        onClick={() => {
                          setScannedResult(null);
                          setPage('inventory');
                        }}
                        className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 text-white text-sm font-semibold"
                      >
                        Omborda qo'shish
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err?.message ?? "Noma'lum xatolik" };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-rose-200 p-6 text-center space-y-4 shadow-lg">
            <h2 className="text-lg font-bold text-rose-700">Sahifani yuklashda xatolik</h2>
            <p className="text-xs text-slate-600 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold"
            >
              Sahifani yangilash
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <AppErrorBoundary>
      <I18nProvider>
        <ToastProvider>
          <AppShell />
        </ToastProvider>
      </I18nProvider>
    </AppErrorBoundary>
  );
}

export default App;
