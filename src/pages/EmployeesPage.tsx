import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Ban,
  CheckCircle2,
  Edit3,
  Eye,
  Phone,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import { db } from '../db/db';
import { useI18n } from '../i18n/translations';
import type { EmployeeStatus, User, UserRole } from '../types/models';
import { formatUZS } from '../utils/formatters';
import { deleteStaffUser, upsertStaffUser } from '../utils/ledger';
import { canManageEmployees, ROLE_LABELS } from '../utils/rbac';
import { EmployeeDetailModal } from '../components/EmployeeDetailModal';
import { EmployeeModal } from '../components/EmployeeModal';
import { useToast } from '../components/Toast';

interface EmployeesPageProps {
  role: UserRole;
  operatorName: string;
}

const ROLE_BADGE_STYLES: Record<UserRole, string> = {
  OWNER: 'bg-slate-900 text-white',
  OMBORCHI: 'bg-indigo-100 text-indigo-800',
  CASHIER: 'bg-emerald-100 text-emerald-800',
  LOADER: 'bg-amber-100 text-amber-800',
};

export const EmployeesPage: React.FC<EmployeesPageProps> = ({ role, operatorName }) => {
  const { t } = useI18n();
  const { showToast } = useToast();

  const rawUsers = useLiveQuery(() => db.users.toArray(), []) ?? [];
  const users = useMemo(
    () => [...rawUsers].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '')),
    [rawUsers]
  );

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EmployeeStatus>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<User | null>(null);
  const [detailEmployee, setDetailEmployee] = useState<User | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<User | null>(null);

  const stats = useMemo(() => {
    const total = users.length;
    const active = users.filter(
      (u) => (u.status ?? (u.is_active ? 'ACTIVE' : 'INACTIVE')) === 'ACTIVE'
    ).length;
    const inactive = users.filter(
      (u) => (u.status ?? (u.is_active ? 'ACTIVE' : 'INACTIVE')) === 'INACTIVE'
    ).length;
    return { total, active, inactive };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const empStatus: EmployeeStatus = u.status ?? (u.is_active ? 'ACTIVE' : 'INACTIVE');
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (statusFilter !== 'ALL' && empStatus !== statusFilter) return false;
      if (!q) return true;
      const roleLabel = ROLE_LABELS[u.role].toLowerCase();
      return (
        u.full_name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.phone?.toLowerCase().includes(q) ?? false) ||
        (u.department?.toLowerCase().includes(q) ?? false) ||
        roleLabel.includes(q)
      );
    });
  }, [users, search, roleFilter, statusFilter]);

  if (!canManageEmployees(role)) {
    return (
      <div className="rounded-2xl bg-white border border-rose-200 p-8 text-center max-w-md mx-auto mt-10">
        <p className="text-sm font-semibold text-rose-700">
          Ishchilar bo'limi faqat Admin uchun ochiq.
        </p>
      </div>
    );
  }

  const handleToggleStatus = async (emp: User) => {
    const currentStatus: EmployeeStatus =
      emp.status ?? (emp.is_active ? 'ACTIVE' : 'INACTIVE');
    const nextStatus: EmployeeStatus = currentStatus === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE';
    try {
      await upsertStaffUser({
        existingUserId: emp.id,
        full_name: emp.full_name,
        username: emp.username,
        role: emp.role,
        phone: emp.phone,
        department: emp.department,
        permissions: emp.permissions,
        hire_date: emp.hire_date,
        salary_amount: emp.salary_amount,
        salary_type: emp.salary_type,
        status: nextStatus,
        is_active: nextStatus !== 'INACTIVE',
        operatorName,
        operatorRole: role,
      });
      showToast(
        nextStatus === 'INACTIVE'
          ? `${emp.full_name} bloklandi`
          : `${emp.full_name} faollashtirildi`,
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Xatolik', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteUser) return;
    try {
      await deleteStaffUser({
        userId: confirmDeleteUser.id,
        operatorName,
        operatorRole: role,
      });
      showToast(`${confirmDeleteUser.full_name} o'chirildi`, 'success');
      setConfirmDeleteUser(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "O'chirishda xatolik", 'error');
    }
  };

  const getStatusBadge = (u: User) => {
    const st: EmployeeStatus = u.status ?? (u.is_active ? 'ACTIVE' : 'INACTIVE');
    if (st === 'ACTIVE') {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
          {t('statusActive')}
        </span>
      );
    }
    if (st === 'VACATION') {
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
          {t('statusVacation')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800">
        {t('statusInactive')}
      </span>
    );
  };

  const formatSalary = (u: User) => {
    if (!u.salary_amount || u.salary_amount <= 0) return '—';
    const rate =
      u.salary_type === 'KUNLIK'
        ? t('salaryKunlik')
        : u.salary_type === 'SOATLIK'
          ? t('salarySoatlik')
          : t('salaryOylik');
    return `${formatUZS(u.salary_amount)} / ${rate}`;
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t('employeesTitle')}</h1>
          <p className="text-sm text-slate-500">{t('employeesSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingEmployee(null);
            setModalOpen(true);
          }}
          className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-emerald-700 shadow-sm"
        >
          <UserPlus className="w-4 h-4" />
          {t('addEmployee')}
        </button>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">
              {t('totalEmployees')}
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-slate-900 tabular-nums">
              {stats.total} ta
            </div>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">
              {t('activeEmployees')}
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
              {stats.active} ta
            </div>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">
              {t('inactiveEmployees')}
            </div>
            <div className="mt-1.5 text-2xl font-extrabold text-rose-600 tabular-nums">
              {stats.inactive} ta
            </div>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center">
            <UserX className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Search & Filter Panel */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 shadow-sm flex flex-wrap gap-2.5 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchEmployees')}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-10 pr-3 text-base focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
          className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium"
        >
          <option value="ALL">{t('allRoles')}</option>
          <option value="OWNER">{t('roleAdmin')}</option>
          <option value="OMBORCHI">{t('roleOmborchi')}</option>
          <option value="CASHIER">{t('roleCashier')}</option>
          <option value="LOADER">{t('roleLoader')}</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | EmployeeStatus)}
          className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium"
        >
          <option value="ALL">{t('allStatuses')}</option>
          <option value="ACTIVE">{t('statusActive')}</option>
          <option value="VACATION">{t('statusVacation')}</option>
          <option value="INACTIVE">{t('statusInactive')}</option>
        </select>
      </div>

      {/* Desktop Data Table */}
      <div className="hidden lg:block rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{t('colEmployee')}</th>
                <th className="px-4 py-3">{t('colRole')}</th>
                <th className="px-4 py-3">{t('colPhone')}</th>
                <th className="px-4 py-3">{t('colDepartment')}</th>
                <th className="px-4 py-3">{t('colSalary')}</th>
                <th className="px-4 py-3">{t('colStatus')}</th>
                <th className="px-4 py-3 text-right">{t('colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Ishchilar topilmadi.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const initials = u.full_name
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase() ?? '')
                    .join('');
                  const isBlocked =
                    (u.status ?? (u.is_active ? 'ACTIVE' : 'INACTIVE')) === 'INACTIVE';
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {u.avatar_url ? (
                            <img
                              src={u.avatar_url}
                              alt={u.full_name}
                              className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-slate-900 text-emerald-400 font-bold text-xs flex items-center justify-center shrink-0">
                              {initials || 'SF'}
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-slate-900">{u.full_name}</div>
                            <div className="text-xs text-slate-500 font-mono">@{u.username}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold ${ROLE_BADGE_STYLES[u.role]}`}
                        >
                          {ROLE_LABELS[u.role]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{u.phone || '—'}</td>
                      <td className="px-4 py-3 text-slate-700">{u.department || '—'}</td>
                      <td className="px-4 py-3 font-medium text-slate-800 tabular-nums">
                        {formatSalary(u)}
                      </td>
                      <td className="px-4 py-3">{getStatusBadge(u)}</td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailEmployee(u)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1"
                          title={t('view')}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {t('view')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEmployee(u);
                            setModalOpen(true);
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-100 inline-flex items-center gap-1"
                          title={t('edit')}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          {t('edit')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(u)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 ${
                            isBlocked
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                          }`}
                          title={isBlocked ? t('activate') : t('block')}
                        >
                          {isBlocked ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <Ban className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteUser(u)}
                          className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 inline-flex items-center gap-1"
                          title={t('remove')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile & Tablet Cards */}
      <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
        {filteredUsers.length === 0 ? (
          <div className="col-span-full rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
            Ishchilar topilmadi.
          </div>
        ) : (
          filteredUsers.map((u) => {
            const initials = u.full_name
              .split(' ')
              .filter(Boolean)
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase() ?? '')
              .join('');
            const isBlocked =
              (u.status ?? (u.is_active ? 'ACTIVE' : 'INACTIVE')) === 'INACTIVE';
            return (
              <div
                key={u.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    {u.avatar_url ? (
                      <img
                        src={u.avatar_url}
                        alt={u.full_name}
                        className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-slate-900 text-emerald-400 font-bold text-xs flex items-center justify-center shrink-0">
                        {initials || 'SF'}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{u.full_name}</div>
                      <div className="text-xs text-slate-500 font-mono">@{u.username}</div>
                    </div>
                  </div>
                  {getStatusBadge(u)}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-bold ${ROLE_BADGE_STYLES[u.role]}`}
                  >
                    {ROLE_LABELS[u.role]}
                  </span>
                  {u.department && (
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                      {u.department}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600 pt-1 border-t border-slate-100">
                  <span className="flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5" />
                    {u.phone || '—'}
                  </span>
                  <span className="font-semibold text-slate-800 tabular-nums">
                    {formatSalary(u)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDetailEmployee(u)}
                    className="flex-1 min-h-[42px] rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    {t('view')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEmployee(u);
                      setModalOpen(true);
                    }}
                    className="flex-1 min-h-[42px] rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5"
                  >
                    <Edit3 className="w-4 h-4" />
                    {t('edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleStatus(u)}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center ${
                      isBlocked
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-amber-200 bg-amber-50 text-amber-800'
                    }`}
                  >
                    {isBlocked ? <CheckCircle2 className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteUser(u)}
                    className="min-h-[42px] px-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <EmployeeModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        editingEmployee={editingEmployee}
        operatorName={operatorName}
        operatorRole={role}
      />

      <EmployeeDetailModal
        employee={detailEmployee}
        onClose={() => setDetailEmployee(null)}
      />

      {confirmDeleteUser && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="font-bold text-lg text-rose-700">Ishchini o'chirish</h3>
            <p className="text-sm text-slate-600">
              <span className="font-semibold">{confirmDeleteUser.full_name}</span> (@
              {confirmDeleteUser.username}) hisobini butunlay o'chirmoqchimisiz?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700"
              >
                {t('remove')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
