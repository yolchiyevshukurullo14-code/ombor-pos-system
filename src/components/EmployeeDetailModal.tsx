import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Activity,
  Calendar,
  Clock,
  MapPin,
  Phone,
  Shield,
  ShoppingCart,
  Package,
  X,
} from 'lucide-react';
import { db } from '../db/db';
import type { User } from '../types/models';
import { formatDate, formatDateTime, formatNumber, formatUZS } from '../utils/formatters';
import { getEffectivePermissions, PERMISSION_LABELS, ROLE_LABELS } from '../utils/rbac';

interface EmployeeDetailModalProps {
  employee: User | null;
  onClose: () => void;
}

interface ActivityEntry {
  id: string;
  kind: 'SALE' | 'IN' | 'RETURN' | 'AUDIT';
  title: string;
  subtitle: string;
  amountText?: string;
  createdAt: string;
}

export const EmployeeDetailModal: React.FC<EmployeeDetailModalProps> = ({
  employee,
  onClose,
}) => {
  const sales = useLiveQuery(() => db.sales.toArray(), []) ?? [];
  const movements = useLiveQuery(() => db.stock_movements.toArray(), []) ?? [];
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const returns = useLiveQuery(() => db.returns.toArray(), []) ?? [];
  const auditLogs = useLiveQuery(() => db.audit_logs.toArray(), []) ?? [];

  const activityData = useMemo(() => {
    if (!employee) {
      return { totalSalesCount: 0, totalSalesAmount: 0, totalInboundCount: 0, entries: [] as ActivityEntry[] };
    }
    const productNames = new Map(products.map((p) => [p.id, p]));
    const opName = employee.full_name.toLowerCase();

    const empSales = sales.filter((s) => s.operator_name.toLowerCase() === opName);
    const empInbound = movements.filter(
      (m) => m.operator_name.toLowerCase() === opName && m.type !== 'OUT'
    );
    const empReturns = returns.filter((r) => r.operator_name.toLowerCase() === opName);
    const empAudits = auditLogs.filter((a) => a.operator_name.toLowerCase() === opName);

    const entries: ActivityEntry[] = [];

    for (const s of empSales) {
      entries.push({
        id: `sale-${s.id}`,
        kind: 'SALE',
        title: `Savdo: ${s.receipt_number} (${s.payment_method})`,
        subtitle: s.items
          .map((i) => `${i.name} (${formatNumber(i.quantity)} ${i.unit})`)
          .join(', '),
        amountText: formatUZS(s.total_amount),
        createdAt: s.created_at,
      });
    }

    for (const m of empInbound) {
      const prod = productNames.get(m.product_id);
      entries.push({
        id: `mov-${m.id}`,
        kind: 'IN',
        title: `${m.type === 'IN' ? 'Kirim' : m.type === 'RETURN_IN' ? 'Vozvrat kirim' : 'Tuzatish'}: ${
          prod?.name ?? 'Mahsulot'
        }`,
        subtitle: m.note || m.reference_id,
        amountText: `${m.quantity >= 0 ? '+' : ''}${formatNumber(m.quantity)} ${prod?.unit ?? ''}`,
        createdAt: m.created_at,
      });
    }

    for (const r of empReturns) {
      entries.push({
        id: `ret-${r.id}`,
        kind: 'RETURN',
        title: `Vozvrat: ${r.return_number} (${r.original_receipt_number})`,
        subtitle: r.reason,
        amountText: `-${formatUZS(r.total_return_amount)}`,
        createdAt: r.created_at,
      });
    }

    for (const a of empAudits) {
      entries.push({
        id: `aud-${a.id}`,
        kind: 'AUDIT',
        title: a.action,
        subtitle: a.details,
        createdAt: a.created_at,
      });
    }

    entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      totalSalesCount: empSales.length,
      totalSalesAmount: empSales.reduce((acc, s) => acc + s.total_amount, 0),
      totalInboundCount: empInbound.filter((m) => m.type === 'IN').length,
      entries: entries.slice(0, 60),
    };
  }, [employee, sales, movements, products, returns, auditLogs]);

  if (!employee) return null;

  const initials = employee.full_name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const perms = getEffectivePermissions(employee);
  const status = employee.status ?? (employee.is_active ? 'ACTIVE' : 'INACTIVE');

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3 min-w-0">
            {employee.avatar_url ? (
              <img
                src={employee.avatar_url}
                alt={employee.full_name}
                className="w-11 h-11 rounded-xl object-cover border border-white/20 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center justify-center shrink-0">
                {initials || 'SF'}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="font-bold text-base truncate">{employee.full_name}</h3>
              <p className="text-xs text-slate-300 font-mono">
                @{employee.username} · {ROLE_LABELS[employee.role]}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Info Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center gap-2.5">
              <Phone className="w-4 h-4 text-slate-500 shrink-0" />
              <div>
                <div className="text-[11px] text-slate-500">Telefon raqam</div>
                <div className="font-semibold text-slate-900">
                  {employee.phone || 'Kiritilmagan'}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center gap-2.5">
              <MapPin className="w-4 h-4 text-slate-500 shrink-0" />
              <div>
                <div className="text-[11px] text-slate-500">Mas'ul bo'limi</div>
                <div className="font-semibold text-slate-900">
                  {employee.department || 'Belgilanmagan'}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center gap-2.5">
              <Calendar className="w-4 h-4 text-slate-500 shrink-0" />
              <div>
                <div className="text-[11px] text-slate-500">Ishga kirgan sana / Maosh</div>
                <div className="font-semibold text-slate-900">
                  {formatDate(employee.hire_date ?? employee.created_at)} ·{' '}
                  {employee.salary_amount
                    ? `${formatUZS(employee.salary_amount)} (${
                        employee.salary_type === 'KUNLIK'
                          ? 'Kunlik'
                          : employee.salary_type === 'SOATLIK'
                            ? 'Soatlik'
                            : 'Oylik'
                      })`
                    : 'Belgilanmagan'}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-slate-500 shrink-0" />
              <div>
                <div className="text-[11px] text-slate-500">Oxirgi kirish · Holat</div>
                <div className="font-semibold text-slate-900">
                  {employee.last_login_at ? formatDateTime(employee.last_login_at) : 'Hali kirmagan'}{' '}
                  ·{' '}
                  <span
                    className={
                      status === 'ACTIVE'
                        ? 'text-emerald-700'
                        : status === 'VACATION'
                          ? 'text-amber-700'
                          : 'text-rose-700'
                    }
                  >
                    {status === 'ACTIVE' ? 'Faol' : status === 'VACATION' ? "Ta'tilda" : 'Nofaol'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Permissions */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500">
              <Shield className="w-3.5 h-3.5 text-emerald-600" />
              Ruxsatlar
            </div>
            <div className="flex flex-wrap gap-1.5">
              {perms.map((p) => (
                <span
                  key={p}
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800"
                >
                  {PERMISSION_LABELS[p]}
                </span>
              ))}
            </div>
          </div>

          {/* Summary KPIs */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
                <ShoppingCart className="w-3.5 h-3.5" />
                Sotuvlar soni
              </div>
              <div className="text-lg font-extrabold text-emerald-950 mt-1 tabular-nums">
                {activityData.totalSalesCount} ta
              </div>
            </div>
            <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
              <div className="text-[11px] font-semibold text-blue-800">Jami savdo</div>
              <div className="text-base font-extrabold text-blue-950 mt-1 tabular-nums">
                {formatUZS(activityData.totalSalesAmount)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <Package className="w-3.5 h-3.5" />
                Kirimlar soni
              </div>
              <div className="text-lg font-extrabold text-slate-900 mt-1 tabular-nums">
                {activityData.totalInboundCount} ta
              </div>
            </div>
          </div>

          {/* Activity Log */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500">
              <Activity className="w-3.5 h-3.5 text-slate-600" />
              Bajargan amallari tarixi ({activityData.entries.length})
            </div>

            <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {activityData.entries.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  Hozircha bajarilgan amallar qayd etilmagan.
                </div>
              ) : (
                activityData.entries.map((e) => (
                  <div key={e.id} className="p-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">{e.title}</div>
                      <div className="text-xs text-slate-600 line-clamp-1">{e.subtitle}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {formatDateTime(e.createdAt)}
                      </div>
                    </div>
                    {e.amountText && (
                      <div className="text-xs font-bold text-slate-900 shrink-0 tabular-nums">
                        {e.amountText}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
