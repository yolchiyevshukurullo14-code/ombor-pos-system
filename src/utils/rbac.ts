import type { PageRoute, PermissionKey, User, UserRole } from '../types/models';

export const ROLE_LABELS: Record<UserRole, string> = {
  OWNER: 'Admin',
  OMBORCHI: 'Omborchi',
  CASHIER: 'Kassir',
  LOADER: 'Yuk tushiruvchi',
};

export const DEFAULT_PERMISSIONS_BY_ROLE: Record<UserRole, PermissionKey[]> = {
  OWNER: ['pos', 'inventory_view', 'inventory_manage', 'debts', 'returns', 'shift', 'reports'],
  OMBORCHI: ['inventory_view', 'inventory_manage'],
  CASHIER: ['pos', 'inventory_view', 'debts', 'returns', 'shift'],
  LOADER: ['inventory_view'],
};

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  pos: 'Kassa (POS) savdosi',
  inventory_view: "Omborni ko'rish",
  inventory_manage: 'Omborga kirim-chiqim / tuzatish',
  debts: 'Qarz daftari (Nasiya)',
  returns: 'Vozvrat rasmiylashtirish',
  shift: 'Smena ochish / yopish',
  reports: "Hisobotlar va foydani ko'rish",
};

export function getEffectivePermissions(user: Pick<User, 'role' | 'permissions'>): PermissionKey[] {
  if (user.role === 'OWNER') return DEFAULT_PERMISSIONS_BY_ROLE.OWNER;
  if (user.permissions && user.permissions.length > 0) return user.permissions;
  return DEFAULT_PERMISSIONS_BY_ROLE[user.role] ?? ['pos'];
}

export function isOwner(role: UserRole): boolean {
  return role === 'OWNER';
}

export function canAccessPage(
  role: UserRole,
  page: PageRoute,
  permissions?: PermissionKey[]
): boolean {
  if (role === 'OWNER') return true;
  if (page === 'employees' || page === 'settings') return false;
  const perms = permissions && permissions.length > 0 ? permissions : DEFAULT_PERMISSIONS_BY_ROLE[role];
  if (page === 'dashboard') return perms.includes('reports') || perms.includes('pos') || perms.includes('inventory_view');
  if (page === 'pos') return perms.includes('pos');
  if (page === 'inventory') return perms.includes('inventory_view') || perms.includes('inventory_manage');
  if (page === 'debts') return perms.includes('debts');
  if (page === 'returns') return perms.includes('returns');
  if (page === 'shift') return perms.includes('shift');
  return false;
}

export function canViewCostAndProfit(role: UserRole, permissions?: PermissionKey[]): boolean {
  if (role === 'OWNER') return true;
  return Boolean(permissions?.includes('reports'));
}

export function canEditPrices(role: UserRole): boolean {
  return role === 'OWNER';
}

export function canBulkImport(role: UserRole): boolean {
  return role === 'OWNER';
}

export function canAdjustStockOrRestock(role: UserRole, permissions?: PermissionKey[]): boolean {
  if (role === 'OWNER') return true;
  return Boolean(permissions?.includes('inventory_manage'));
}

export function canManageSettingsAndBackup(role: UserRole): boolean {
  return role === 'OWNER';
}

export function canManageEmployees(role: UserRole): boolean {
  return role === 'OWNER';
}
