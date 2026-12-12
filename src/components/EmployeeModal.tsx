import React, { useEffect, useState } from 'react';
import { Shield, UserPlus, X } from 'lucide-react';
import type {
  EmployeeStatus,
  PermissionKey,
  SalaryType,
  User,
  UserRole,
} from '../types/models';
import { upsertStaffUser } from '../utils/ledger';
import {
  DEFAULT_PERMISSIONS_BY_ROLE,
  PERMISSION_LABELS,
  ROLE_LABELS,
} from '../utils/rbac';
import { useToast } from './Toast';

interface EmployeeModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingEmployee: User | null;
  operatorName: string;
  operatorRole: UserRole;
}

const ALL_PERMISSIONS: PermissionKey[] = [
  'pos',
  'inventory_view',
  'inventory_manage',
  'debts',
  'returns',
  'shift',
  'reports',
];

const ROLES: UserRole[] = ['CASHIER', 'OMBORCHI', 'LOADER', 'OWNER'];

export const EmployeeModal: React.FC<EmployeeModalProps> = ({
  isOpen,
  onClose,
  editingEmployee,
  operatorName,
  operatorRole,
}) => {
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('CASHIER');
  const [department, setDepartment] = useState('1-kassa');
  const [permissions, setPermissions] = useState<PermissionKey[]>(
    DEFAULT_PERMISSIONS_BY_ROLE.CASHIER
  );
  const [hireDate, setHireDate] = useState(new Date().toISOString().slice(0, 10));
  const [salaryAmount, setSalaryAmount] = useState('');
  const [salaryType, setSalaryType] = useState<SalaryType>('OYLIK');
  const [status, setStatus] = useState<EmployeeStatus>('ACTIVE');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingEmployee) {
      setFullName(editingEmployee.full_name);
      setPhone(editingEmployee.phone ?? '');
      setUsername(editingEmployee.username);
      setPassword('');
      setRole(editingEmployee.role);
      setDepartment(editingEmployee.department ?? '');
      setPermissions(
        editingEmployee.permissions && editingEmployee.permissions.length > 0
          ? editingEmployee.permissions
          : DEFAULT_PERMISSIONS_BY_ROLE[editingEmployee.role]
      );
      setHireDate(editingEmployee.hire_date ?? editingEmployee.created_at.slice(0, 10));
      setSalaryAmount(
        editingEmployee.salary_amount ? String(editingEmployee.salary_amount) : ''
      );
      setSalaryType(editingEmployee.salary_type ?? 'OYLIK');
      setStatus(
        editingEmployee.status ?? (editingEmployee.is_active ? 'ACTIVE' : 'INACTIVE')
      );
    } else {
      setFullName('');
      setPhone('');
      setUsername('');
      setPassword('');
      setRole('CASHIER');
      setDepartment('1-kassa');
      setPermissions(DEFAULT_PERMISSIONS_BY_ROLE.CASHIER);
      setHireDate(new Date().toISOString().slice(0, 10));
      setSalaryAmount('');
      setSalaryType('OYLIK');
      setStatus('ACTIVE');
    }
  }, [isOpen, editingEmployee]);

  if (!isOpen) return null;

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    setPermissions(DEFAULT_PERMISSIONS_BY_ROLE[nextRole]);
    if (!editingEmployee) {
      if (nextRole === 'OMBORCHI' || nextRole === 'LOADER') setDepartment('Asosiy ombor');
      else if (nextRole === 'CASHIER') setDepartment('1-kassa');
      else setDepartment("Barcha bo'limlar");
    }
  };

  const togglePermission = (key: PermissionKey) => {
    setPermissions((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await upsertStaffUser({
        existingUserId: editingEmployee?.id,
        full_name: fullName,
        username,
        password,
        role,
        phone,
        department,
        permissions,
        hire_date: hireDate,
        salary_amount: Number(salaryAmount) || 0,
        salary_type: salaryType,
        status,
        is_active: status !== 'INACTIVE',
        operatorName,
        operatorRole,
      });
      showToast(
        editingEmployee ? "Ishchi ma'lumotlari yangilandi" : "Yangi ishchi qo'shildi",
        'success'
      );
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Saqlashda xatolik', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-5 h-5 text-emerald-400" />
            <h3 className="font-bold text-base">
              {editingEmployee ? 'Ishchini tahrirlash' : "+ Yangi ishchi qo'shish"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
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
                placeholder="Masalan: Azizbek Karimov"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Telefon raqami
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+998 90 123 45 67"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Login / Email *
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/\s/g, ''))}
                placeholder="kassir1"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {editingEmployee
                  ? "Vaqtinchalik parol (o'zgartirmasangiz bo'sh qoldiring)"
                  : 'Vaqtinchalik parol *'}
              </label>
              <input
                type="password"
                required={!editingEmployee}
                minLength={editingEmployee ? undefined : 4}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Kamida 4 belgi"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Lavozim
              </label>
              <select
                value={role}
                onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Mas'ul bo'limi
              </label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Asosiy ombor / 1-kassa"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Ishga kirgan sana
              </label>
              <input
                type="date"
                value={hireDate}
                onChange={(e) => setHireDate(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Holati
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as EmployeeStatus)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium"
              >
                <option value="ACTIVE">Faol</option>
                <option value="VACATION">Ta'tilda</option>
                <option value="INACTIVE">Nofaol / Bloklangan</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Maosh miqdori (so'm)
              </label>
              <input
                type="number"
                min={0}
                step="1000"
                value={salaryAmount}
                onChange={(e) => setSalaryAmount(e.target.value)}
                placeholder="4000000"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Stavka turi
              </label>
              <select
                value={salaryType}
                onChange={(e) => setSalaryType(e.target.value as SalaryType)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium"
              >
                <option value="OYLIK">Oylik</option>
                <option value="KUNLIK">Kunlik</option>
                <option value="SOATLIK">Soatlik</option>
              </select>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-700">
              <Shield className="w-4 h-4 text-emerald-600" />
              Ruxsatlar darajasi (Permissions)
            </div>
            {role === 'OWNER' ? (
              <p className="text-xs text-slate-600">
                Admin barcha bo'limlar va tizim sozlamalariga to'liq ruxsatga ega.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ALL_PERMISSIONS.map((perm) => (
                  <label
                    key={perm}
                    className="flex items-center gap-2.5 rounded-xl bg-white border border-slate-200 px-3 py-2 cursor-pointer hover:border-emerald-400"
                  >
                    <input
                      type="checkbox"
                      checked={permissions.includes(perm)}
                      onChange={() => togglePermission(perm)}
                      className="h-4 w-4 rounded accent-emerald-600"
                    />
                    <span className="text-xs font-medium text-slate-800">
                      {PERMISSION_LABELS[perm]}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? 'Saqlanmoqda...' : 'Saqlash'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
