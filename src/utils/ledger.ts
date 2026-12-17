import { db } from '../db/db';
import type {
  AppSettings,
  AuditAction,
  AuditLog,
  CurrencyCode,
  CustomerDebt,
  DebtPaymentMethod,
  EmployeeStatus,
  PaymentMethod,
  PermissionKey,
  Product,
  ReceiptPaperWidth,
  RefundMethod,
  ReturnItem,
  ReturnReason,
  ReturnRecord,
  SalaryType,
  Sale,
  SaleItem,
  Shift,
  StockMovement,
  Store,
  UnitType,
  User,
  UserRole,
} from '../types/models';
import { hashPassword, verifyPassword } from './auth';
import {
  formatDateTime,
  formatNumber,
  formatUZS,
  generateDocNumber,
  generateId,
  normalizeBarcode,
  roundMoney,
  roundQty,
} from './formatters';
import {
  DEFAULT_PERMISSIONS_BY_ROLE,
  canAdjustStockOrRestock,
  canBulkImport,
  canEditPrices,
  canManageSettingsAndBackup,
} from './rbac';
import { enqueueSync, triggerBackgroundSync } from '../services/syncEngine';

export function computeStockMap(movements: StockMovement[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of movements) {
    const prev = map.get(m.product_id) ?? 0;
    map.set(m.product_id, roundQty(prev + m.quantity));
  }
  return map;
}

export async function getProductStock(productId: string): Promise<number> {
  const movements = await db.stock_movements.where('product_id').equals(productId).toArray();
  let total = 0;
  for (const m of movements) {
    total += m.quantity;
  }
  return roundQty(total);
}

export async function logAudit(params: {
  store_id?: string;
  action: AuditAction;
  entity_type: string;
  entity_id: string;
  details: string;
  operator_name: string;
  operator_role: UserRole;
}): Promise<AuditLog> {
  const storeId =
    params.store_id !== undefined
      ? params.store_id
      : (await db.app_settings.get('default'))?.store_id;
  const entry: AuditLog = {
    id: generateId(),
    store_id: storeId,
    action: params.action,
    entity_type: params.entity_type,
    entity_id: params.entity_id,
    details: params.details,
    operator_name: params.operator_name,
    operator_role: params.operator_role,
    created_at: new Date().toISOString(),
  };
  await db.audit_logs.add(entry);
  await enqueueSync('audit_logs', entry.id, 'UPSERT', entry);
  return entry;
}

async function assertOwnerOrLog(
  role: UserRole,
  operatorName: string,
  actionDesc: string,
  entityType: string,
  entityId: string
): Promise<void> {
  if (role !== 'OWNER') {
    await logAudit({
      action: 'UNAUTHORIZED_ACCESS',
      entity_type: entityType,
      entity_id: entityId,
      details: `Ruxsatsiz urinish (${actionDesc})`,
      operator_name: operatorName,
      operator_role: role,
    });
    triggerBackgroundSync();
    throw new Error("Bu amal faqat do'kon Egasi uchun ruxsat etilgan!");
  }
}

export async function getActiveSettings(): Promise<AppSettings> {
  const existing = await db.app_settings.get('default');
  if (existing) return existing;
  const fallback: AppSettings = {
    id: 'default',
    store_id: '',
    store_name: 'SavdoFlow',
    store_phone: '',
    store_address: '',
    receipt_footer: 'Xaridingiz uchun rahmat!',
    active_operator_name: '',
    updated_at: new Date().toISOString(),
  };
  return fallback;
}

export async function initializeSystem(params: {
  storeName: string;
  storePhone: string;
  storeAddress: string;
  ownerFullName: string;
  ownerUsername: string;
  ownerPassword: string;
  openingCash: number;
}): Promise<{ user: User; settings: AppSettings }> {
  const existingUsersCount = await db.users.count();
  if (existingUsersCount > 0) {
    throw new Error('Tizim allaqachon ishga tushirilgan');
  }

  const storeName = params.storeName.trim();
  const fullName = params.ownerFullName.trim();
  const username = params.ownerUsername.trim().toLowerCase();
  if (!storeName) throw new Error("Do'kon nomi kiritilishi shart");
  if (!fullName) throw new Error('Ism-familiya kiritilishi shart');
  if (username.length < 3) throw new Error("Login kamida 3 ta belgidan iborat bo'lishi kerak");
  if (params.ownerPassword.length < 4) {
    throw new Error("Parol kamida 4 ta belgidan iborat bo'lishi kerak");
  }

  const now = new Date().toISOString();
  const storeId = generateId();
  const passwordHash = await hashPassword(params.ownerPassword);

  const store: Store = {
    id: storeId,
    name: storeName,
    phone: params.storePhone.trim(),
    address: params.storeAddress.trim(),
    created_at: now,
    updated_at: now,
  };

  const ownerUser: User = {
    id: generateId(),
    store_id: storeId,
    full_name: fullName,
    username,
    password_hash: passwordHash,
    plain_password: params.ownerPassword,
    role: 'OWNER',
    phone: params.storePhone.trim(),
    department: "Barcha bo'limlar",
    permissions: DEFAULT_PERMISSIONS_BY_ROLE.OWNER,
    hire_date: now.slice(0, 10),
    salary_amount: 0,
    salary_type: 'OYLIK',
    status: 'ACTIVE',
    last_login_at: now,
    is_active: true,
    created_at: now,
    updated_at: now,
    synced: false,
  };

  const settings: AppSettings = {
    id: 'default',
    store_id: storeId,
    store_name: storeName,
    store_phone: params.storePhone.trim(),
    store_address: params.storeAddress.trim(),
    receipt_footer: 'Xaridingiz uchun rahmat! Yana kutamiz.',
    active_operator_name: fullName,
    updated_at: now,
  };

  const openingCash = roundMoney(Math.max(0, params.openingCash));
  const initialShift: Shift = {
    id: generateId(),
    store_id: storeId,
    shift_number: generateDocNumber('SMN', 1),
    status: 'OPEN',
    opened_at: now,
    opened_by: fullName,
    opening_cash: openingCash,
    expected_cash: openingCash,
    expected_card: 0,
    nasiya_sales_total: 0,
    debt_collections_cash: 0,
    debt_collections_card: 0,
    returns_cash_total: 0,
    returns_card_total: 0,
    returns_nasiya_total: 0,
    updated_at: now,
    synced: false,
  };

  await db.transaction(
    'rw',
    [db.stores, db.users, db.app_settings, db.shifts, db.audit_logs, db.sync_queue],
    async () => {
      await db.stores.put(store);
      await enqueueSync('stores', store.id, 'UPSERT', store);

      await db.users.add(ownerUser);
      await enqueueSync('users', ownerUser.id, 'UPSERT', ownerUser);

      await db.app_settings.put(settings);
      await enqueueSync('app_settings', settings.id, 'UPSERT', settings);

      await db.shifts.add(initialShift);
      await enqueueSync('shifts', initialShift.id, 'UPSERT', initialShift);

      await logAudit({
        store_id: storeId,
        action: 'SYSTEM_INITIALIZED',
        entity_type: 'stores',
        entity_id: storeId,
        details: `Do'kon ishga tushirildi: ${storeName}. Egasi: ${fullName} (@${username})`,
        operator_name: fullName,
        operator_role: 'OWNER',
      });
    }
  );

  triggerBackgroundSync();
  return { user: ownerUser, settings };
}

export async function authenticateUser(
  username: string,
  password: string
): Promise<User> {
  const cleanUsername = username.trim().toLowerCase();
  if (!cleanUsername || !password) {
    throw new Error('Login va parolni kiriting');
  }
  const allUsers = await db.users.toArray();
  const user = allUsers.find((u) => u.username.toLowerCase() === cleanUsername);
  if (!user) {
    throw new Error("Login yoki parol noto'g'ri");
  }
  if (!user.is_active) {
    throw new Error("Bu hisob faolsizlantirilgan. Do'kon egasiga murojaat qiling.");
  }
  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    await logAudit({
      store_id: user.store_id,
      action: 'UNAUTHORIZED_ACCESS',
      entity_type: 'users',
      entity_id: user.id,
      details: `Noto'g'ri parol kiritildi (@${user.username})`,
      operator_name: user.full_name,
      operator_role: user.role,
    });
    throw new Error("Login yoki parol noto'g'ri");
  }

  const loginAt = new Date().toISOString();
  const upgradedHash = !user.password_hash.startsWith('pbkdf2$')
    ? await hashPassword(password)
    : user.password_hash;

  const updatedUser: User = {
    ...user,
    password_hash: upgradedHash,
    last_login_at: loginAt,
    updated_at: loginAt,
    synced: false,
  };
  await db.users.put(updatedUser);
  await enqueueSync('users', updatedUser.id, 'UPSERT', updatedUser);
  triggerBackgroundSync();

  return updatedUser;
}

export async function registerUser(params: {
  fullName: string;
  username: string;
  phone?: string;
  password: string;
}): Promise<User> {
  const fullName = params.fullName.trim();
  const username = params.username.trim().toLowerCase().replace(/\s+/g, '');
  if (!fullName) throw new Error('Ism-familiya kiritilishi shart');
  if (username.length < 3) throw new Error("Login kamida 3 ta belgidan iborat bo'lishi kerak");
  if (params.password.length < 4) {
    throw new Error("Parol kamida 4 ta belgidan iborat bo'lishi kerak");
  }

  const allUsers = await db.users.toArray();
  if (allUsers.some((u) => u.username.toLowerCase() === username)) {
    throw new Error("Bu login band. Boshqa login tanlang.");
  }

  const settings = await getActiveSettings();
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(params.password);
  const role: UserRole = allUsers.length === 0 ? 'OWNER' : 'CASHIER';

  const newUser: User = {
    id: generateId(),
    store_id: settings.store_id,
    full_name: fullName,
    username,
    password_hash: passwordHash,
    plain_password: params.password,
    role,
    phone: params.phone?.trim() ?? '',
    department: '',
    permissions: DEFAULT_PERMISSIONS_BY_ROLE[role],
    hire_date: now.slice(0, 10),
    salary_amount: 0,
    salary_type: 'OYLIK',
    status: 'ACTIVE',
    is_active: true,
    last_login_at: now,
    created_at: now,
    updated_at: now,
    synced: false,
  };

  await db.transaction('rw', [db.users, db.audit_logs, db.sync_queue], async () => {
    await db.users.add(newUser);
    await enqueueSync('users', newUser.id, 'UPSERT', newUser);
    await logAudit({
      store_id: settings.store_id,
      action: 'USER_CHANGED',
      entity_type: 'users',
      entity_id: newUser.id,
      details: `Ro'yxatdan o'tdi: ${newUser.full_name} (@${newUser.username}, ${newUser.role})`,
      operator_name: newUser.full_name,
      operator_role: newUser.role,
    });
  });

  triggerBackgroundSync();
  return newUser;
}

function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

export async function resetUserPassword(params: {
  username: string;
  phone?: string;
  newPassword: string;
}): Promise<User> {
  const cleanUsername = params.username.trim().toLowerCase().replace(/\s+/g, '');
  if (!cleanUsername) {
    throw new Error('Loginni kiriting');
  }
  if (params.newPassword.length < 4) {
    throw new Error("Yangi parol kamida 4 ta belgidan iborat bo'lishi kerak");
  }

  const allUsers = await db.users.toArray();
  const user = allUsers.find((u) => u.username.toLowerCase() === cleanUsername);
  if (!user) {
    throw new Error("Bunday loginli foydalanuvchi topilmadi");
  }
  if (!user.is_active) {
    throw new Error("Bu hisob faolsizlantirilgan. Do'kon egasiga murojaat qiling.");
  }

  const savedDigits = normalizePhoneDigits(user.phone ?? '');
  if (savedDigits.length >= 7) {
    const inputDigits = normalizePhoneDigits(params.phone ?? '');
    if (!inputDigits) {
      throw new Error("Tasdiqlash uchun ro'yxatdan o'tgan telefon raqamni kiriting");
    }
    const tailLen = Math.min(7, savedDigits.length);
    if (!inputDigits.endsWith(savedDigits.slice(-tailLen))) {
      throw new Error("Telefon raqam bu hisobga mos kelmadi");
    }
  }

  const now = new Date().toISOString();
  const passwordHash = await hashPassword(params.newPassword);
  const updatedUser: User = {
    ...user,
    password_hash: passwordHash,
    plain_password: params.newPassword,
    updated_at: now,
    synced: false,
  };

  await db.transaction('rw', [db.users, db.audit_logs, db.sync_queue], async () => {
    await db.users.put(updatedUser);
    await enqueueSync('users', updatedUser.id, 'UPSERT', updatedUser);
    await logAudit({
      store_id: user.store_id,
      action: 'USER_CHANGED',
      entity_type: 'users',
      entity_id: updatedUser.id,
      details: `Parol tiklandi (Kirish oynasidan): @${updatedUser.username}`,
      operator_name: updatedUser.full_name,
      operator_role: updatedUser.role,
    });
  });

  triggerBackgroundSync();
  return updatedUser;
}

export async function ensureDefaultAdminAccount(): Promise<void> {
  const allUsers = await db.users.toArray();
  const existingAdmin = allUsers.find((u) => u.username.toLowerCase() === 'admin');
  if (existingAdmin) return;

  const settings = await getActiveSettings();
  const now = new Date().toISOString();
  const passwordHash = await hashPassword('admin');
  const adminUser: User = {
    id: generateId(),
    store_id: settings.store_id || '',
    full_name: 'Administrator',
    username: 'admin',
    password_hash: passwordHash,
    plain_password: 'admin',
    role: 'OWNER',
    phone: '',
    department: "Barcha bo'limlar",
    permissions: DEFAULT_PERMISSIONS_BY_ROLE.OWNER,
    hire_date: now.slice(0, 10),
    salary_amount: 0,
    salary_type: 'OYLIK',
    status: 'ACTIVE',
    is_active: true,
    created_at: now,
    updated_at: now,
    synced: false,
  };
  await db.users.add(adminUser);
}

export async function updateOwnProfile(params: {
  userId: string;
  fullName: string;
  phone?: string;
  avatarUrl?: string | null;
  currentPassword?: string;
  newPassword?: string;
}): Promise<User> {
  const user = await db.users.get(params.userId);
  if (!user) throw new Error('Foydalanuvchi topilmadi');

  const fullName = params.fullName.trim();
  if (!fullName) throw new Error('Ism-familiya kiritilishi shart');

  let passwordHash = user.password_hash;
  if (params.newPassword && params.newPassword.length > 0) {
    if (!params.currentPassword) {
      throw new Error('Parolni almashtirish uchun joriy parolni kiriting');
    }
    const valid = await verifyPassword(params.currentPassword, user.password_hash);
    if (!valid) {
      throw new Error("Joriy parol noto'g'ri");
    }
    if (params.newPassword.length < 4) {
      throw new Error("Yangi parol kamida 4 ta belgidan iborat bo'lishi kerak");
    }
    passwordHash = await hashPassword(params.newPassword);
  }

  const now = new Date().toISOString();
  const updated: User = {
    ...user,
    full_name: fullName,
    phone: params.phone !== undefined ? params.phone.trim() : user.phone,
    avatar_url: params.avatarUrl === null ? undefined : (params.avatarUrl ?? user.avatar_url),
    password_hash: passwordHash,
    plain_password:
      params.newPassword && params.newPassword.length > 0
        ? params.newPassword
        : user.plain_password,
    updated_at: now,
    synced: false,
  };

  await db.transaction('rw', [db.users, db.app_settings, db.audit_logs, db.sync_queue], async () => {
    await db.users.put(updated);
    await enqueueSync('users', updated.id, 'UPSERT', updated);
    const settings = await db.app_settings.get('default');
    if (settings && settings.active_operator_name === user.full_name) {
      const updSettings = { ...settings, active_operator_name: fullName, updated_at: now };
      await db.app_settings.put(updSettings);
      await enqueueSync('app_settings', updSettings.id, 'UPSERT', updSettings);
    }
    await logAudit({
      store_id: updated.store_id,
      action: 'PROFILE_UPDATED',
      entity_type: 'users',
      entity_id: updated.id,
      details: `Profil yangilandi: ${updated.full_name} (@${updated.username})`,
      operator_name: updated.full_name,
      operator_role: updated.role,
    });
  });

  triggerBackgroundSync();
  return updated;
}

export async function archiveProduct(params: {
  productId: string;
  operatorName: string;
  operatorRole: UserRole;
}): Promise<void> {
  await assertOwnerOrLog(
    params.operatorRole,
    params.operatorName,
    'Mahsulotni arxivlash',
    'products',
    params.productId
  );
  const product = await db.products.get(params.productId);
  if (!product) throw new Error('Tovar topilmadi');
  const updated: Product = {
    ...product,
    is_active: false,
    updated_at: new Date().toISOString(),
    synced: false,
  };
  await db.transaction('rw', [db.products, db.audit_logs, db.sync_queue], async () => {
    await db.products.put(updated);
    await enqueueSync('products', updated.id, 'UPSERT', updated);
    await logAudit({
      action: 'STOCK_ADJUSTMENT',
      entity_type: 'products',
      entity_id: updated.id,
      details: `Mahsulot arxivlandi (faolsizlantirildi): ${updated.name}`,
      operator_name: params.operatorName,
      operator_role: params.operatorRole,
    });
  });
  triggerBackgroundSync();
}

export async function updateCustomerDebtInfo(params: {
  customerId: string;
  full_name: string;
  phone: string;
  due_date?: string;
  note: string;
}): Promise<CustomerDebt> {
  const existing = await db.customers_debts.get(params.customerId);
  if (!existing) throw new Error('Mijoz topilmadi');
  const name = params.full_name.trim();
  if (!name) throw new Error('Mijoz ismi kiritilishi shart');
  const updated: CustomerDebt = {
    ...existing,
    full_name: name,
    phone: params.phone.trim(),
    due_date: params.due_date || undefined,
    note: params.note.trim(),
    updated_at: new Date().toISOString(),
    synced: false,
  };
  await db.transaction('rw', [db.customers_debts, db.sync_queue], async () => {
    await db.customers_debts.put(updated);
    await enqueueSync('customers_debts', updated.id, 'UPSERT', updated);
  });
  triggerBackgroundSync();
  return updated;
}

export async function upsertStaffUser(params: {
  existingUserId?: string;
  full_name: string;
  username: string;
  password?: string;
  role: UserRole;
  phone?: string;
  department?: string;
  permissions?: PermissionKey[];
  hire_date?: string;
  salary_amount?: number;
  salary_type?: SalaryType;
  status?: EmployeeStatus;
  is_active: boolean;
  operatorName: string;
  operatorRole: UserRole;
}): Promise<User> {
  await assertOwnerOrLog(
    params.operatorRole,
    params.operatorName,
    'Xodimlar boshqaruvi',
    'users',
    params.existingUserId ?? 'new'
  );

  const settings = await getActiveSettings();
  const fullName = params.full_name.trim();
  const username = params.username.trim().toLowerCase();
  if (!fullName) throw new Error('Ism-familiya kiritilishi shart');
  if (username.length < 3) throw new Error("Login kamida 3 ta belgi bo'lishi kerak");

  const allUsers = await db.users.toArray();
  const dup = allUsers.find(
    (u) => u.username.toLowerCase() === username && u.id !== params.existingUserId
  );
  if (dup) throw new Error(`"${username}" logini allaqachon band`);

  const now = new Date().toISOString();
  const nextStatus: EmployeeStatus =
    params.status ?? (params.is_active ? 'ACTIVE' : 'INACTIVE');
  const effectiveActive = nextStatus !== 'INACTIVE' && params.is_active;
  const effectivePerms =
    params.role === 'OWNER'
      ? DEFAULT_PERMISSIONS_BY_ROLE.OWNER
      : params.permissions && params.permissions.length > 0
        ? params.permissions
        : DEFAULT_PERMISSIONS_BY_ROLE[params.role];

  if (params.existingUserId) {
    const existing = await db.users.get(params.existingUserId);
    if (!existing) throw new Error('Xodim topilmadi');

    if (existing.role === 'OWNER' && !effectiveActive) {
      const otherActiveOwner = allUsers.some(
        (u) => u.id !== existing.id && u.role === 'OWNER' && u.is_active
      );
      if (!otherActiveOwner) {
        throw new Error("Kamida bitta faol Admin hisobi bo'lishi shart");
      }
    }

    let passwordHash = existing.password_hash;
    let plainPassword = existing.plain_password;
    if (params.password && params.password.trim().length > 0) {
      if (params.password.length < 4) {
        throw new Error("Yangi parol kamida 4 ta belgidan iborat bo'lishi kerak");
      }
      passwordHash = await hashPassword(params.password);
      plainPassword = params.password;
    }

    const updated: User = {
      ...existing,
      full_name: fullName,
      username,
      password_hash: passwordHash,
      plain_password: plainPassword,
      role: params.role,
      phone: params.phone?.trim() ?? existing.phone ?? '',
      department: params.department?.trim() ?? existing.department ?? '',
      permissions: effectivePerms,
      hire_date: params.hire_date ?? existing.hire_date ?? now.slice(0, 10),
      salary_amount:
        params.salary_amount !== undefined
          ? roundMoney(Math.max(0, params.salary_amount))
          : existing.salary_amount ?? 0,
      salary_type: params.salary_type ?? existing.salary_type ?? 'OYLIK',
      status: nextStatus,
      is_active: effectiveActive,
      updated_at: now,
      synced: false,
    };

    await db.transaction('rw', [db.users, db.audit_logs, db.sync_queue], async () => {
      await db.users.put(updated);
      await enqueueSync('users', updated.id, 'UPSERT', updated);
      await logAudit({
        store_id: updated.store_id,
        action: 'USER_CHANGED',
        entity_type: 'users',
        entity_id: updated.id,
        details: `Xodim yangilandi: ${updated.full_name} (@${updated.username}, ${updated.role}, ${updated.status})`,
        operator_name: params.operatorName,
        operator_role: params.operatorRole,
      });
    });
    triggerBackgroundSync();
    return updated;
  } else {
    if (!params.password || params.password.length < 4) {
      throw new Error("Parol kamida 4 ta belgidan iborat bo'lishi kerak");
    }
    const passwordHash = await hashPassword(params.password);
    const created: User = {
      id: generateId(),
      store_id: settings.store_id,
      full_name: fullName,
      username,
      password_hash: passwordHash,
      plain_password: params.password,
      role: params.role,
      phone: params.phone?.trim() ?? '',
      department: params.department?.trim() ?? '',
      permissions: effectivePerms,
      hire_date: params.hire_date || now.slice(0, 10),
      salary_amount: roundMoney(Math.max(0, params.salary_amount ?? 0)),
      salary_type: params.salary_type ?? 'OYLIK',
      status: nextStatus,
      is_active: effectiveActive,
      created_at: now,
      updated_at: now,
      synced: false,
    };

    await db.transaction('rw', [db.users, db.audit_logs, db.sync_queue], async () => {
      await db.users.add(created);
      await enqueueSync('users', created.id, 'UPSERT', created);
      await logAudit({
        store_id: created.store_id,
        action: 'USER_CHANGED',
        entity_type: 'users',
        entity_id: created.id,
        details: `Yangi ishchi qo'shildi: ${created.full_name} (@${created.username}, ${created.role})`,
        operator_name: params.operatorName,
        operator_role: params.operatorRole,
      });
    });
    triggerBackgroundSync();
    return created;
  }
}

export async function deleteStaffUser(params: {
  userId: string;
  operatorName: string;
  operatorRole: UserRole;
}): Promise<void> {
  await assertOwnerOrLog(
    params.operatorRole,
    params.operatorName,
    "Ishchini o'chirish",
    'users',
    params.userId
  );

  const existing = await db.users.get(params.userId);
  if (!existing) throw new Error('Ishchi topilmadi');

  const allUsers = await db.users.toArray();
  if (existing.role === 'OWNER') {
    const otherActiveOwner = allUsers.some(
      (u) => u.id !== existing.id && u.role === 'OWNER' && u.is_active
    );
    if (!otherActiveOwner) {
      throw new Error("Asosiy Admin hisobini o'chirib bo'lmaydi");
    }
  }

  await db.transaction('rw', [db.users, db.audit_logs, db.sync_queue], async () => {
    await db.users.delete(existing.id);
    await enqueueSync('users', existing.id, 'DELETE', { id: existing.id });
    await logAudit({
      store_id: existing.store_id,
      action: 'USER_CHANGED',
      entity_type: 'users',
      entity_id: existing.id,
      details: `Ishchi o'chirildi: ${existing.full_name} (@${existing.username})`,
      operator_name: params.operatorName,
      operator_role: params.operatorRole,
    });
  });
  triggerBackgroundSync();
}

export async function updateStoreSettings(params: {
  store_name: string;
  store_phone: string;
  store_address: string;
  store_tin?: string;
  currency?: CurrencyCode;
  tax_rate_percent?: number;
  receipt_footer: string;
  receipt_paper_width?: ReceiptPaperWidth;
  receipt_show_logo?: boolean;
  receipt_show_qr?: boolean;
  receipt_show_tax_discount?: boolean;
  default_min_stock_alert?: number;
  low_stock_notifications_enabled?: boolean;
  allow_zero_stock_sale?: boolean;
  operatorName: string;
  operatorRole: UserRole;
}): Promise<AppSettings> {
  await assertOwnerOrLog(
    params.operatorRole,
    params.operatorName,
    "Do'kon sozlamalarini o'zgartirish",
    'app_settings',
    'default'
  );

  const current = await getActiveSettings();
  const now = new Date().toISOString();
  const storeId = current.store_id || generateId();
  const updated: AppSettings = {
    ...current,
    store_id: storeId,
    store_name: params.store_name.trim() || current.store_name,
    store_phone: params.store_phone.trim(),
    store_address: params.store_address.trim(),
    store_tin: params.store_tin?.trim() ?? current.store_tin ?? '',
    currency: params.currency ?? current.currency ?? 'UZS',
    tax_rate_percent:
      params.tax_rate_percent !== undefined
        ? Math.min(100, Math.max(0, Number(params.tax_rate_percent) || 0))
        : current.tax_rate_percent ?? 0,
    receipt_footer: params.receipt_footer.trim(),
    receipt_paper_width: params.receipt_paper_width ?? current.receipt_paper_width ?? '80mm',
    receipt_show_logo: params.receipt_show_logo ?? current.receipt_show_logo ?? true,
    receipt_show_qr: params.receipt_show_qr ?? current.receipt_show_qr ?? true,
    receipt_show_tax_discount:
      params.receipt_show_tax_discount ?? current.receipt_show_tax_discount ?? true,
    default_min_stock_alert:
      params.default_min_stock_alert !== undefined
        ? roundQty(Math.max(0, Number(params.default_min_stock_alert) || 0))
        : current.default_min_stock_alert ?? 5,
    low_stock_notifications_enabled:
      params.low_stock_notifications_enabled ?? current.low_stock_notifications_enabled ?? true,
    allow_zero_stock_sale:
      params.allow_zero_stock_sale ?? current.allow_zero_stock_sale ?? false,
    updated_at: now,
  };

  await db.transaction('rw', [db.app_settings, db.stores, db.sync_queue], async () => {
    await db.app_settings.put(updated);
    await enqueueSync('app_settings', updated.id, 'UPSERT', updated);
    const existingStore = await db.stores.get(storeId);
    const storeRecord: Store = {
      id: storeId,
      name: updated.store_name,
      phone: updated.store_phone,
      address: updated.store_address,
      created_at: existingStore?.created_at ?? now,
      updated_at: now,
    };
    await db.stores.put(storeRecord);
    await enqueueSync('stores', storeRecord.id, 'UPSERT', storeRecord);
  });

  triggerBackgroundSync();
  return updated;
}

export async function getOpenShift(): Promise<Shift | undefined> {
  return db.shifts.where('status').equals('OPEN').first();
}

export async function openNewShift(params: {
  openingCash: number;
  operatorName: string;
}): Promise<Shift> {
  const existing = await getOpenShift();
  if (existing) {
    throw new Error(`Hozir faol smena mavjud (${existing.shift_number}). Avval uni yoping.`);
  }
  const settings = await getActiveSettings();
  const count = await db.shifts.count();
  const now = new Date().toISOString();
  const openingCash = roundMoney(Math.max(0, params.openingCash));
  const shift: Shift = {
    id: generateId(),
    store_id: settings.store_id,
    shift_number: generateDocNumber('SMN', count + 1),
    status: 'OPEN',
    opened_at: now,
    opened_by: params.operatorName,
    opening_cash: openingCash,
    expected_cash: openingCash,
    expected_card: 0,
    nasiya_sales_total: 0,
    debt_collections_cash: 0,
    debt_collections_card: 0,
    returns_cash_total: 0,
    returns_card_total: 0,
    returns_nasiya_total: 0,
    updated_at: now,
    synced: false,
  };
  await db.transaction('rw', [db.shifts, db.sync_queue], async () => {
    await db.shifts.add(shift);
    await enqueueSync('shifts', shift.id, 'UPSERT', shift);
  });
  triggerBackgroundSync();
  return shift;
}

export interface ShiftBreakdown {
  openingCash: number;
  cashSales: number;
  cardSales: number;
  nasiyaSales: number;
  debtCollectionsCash: number;
  debtCollectionsCard: number;
  returnsCash: number;
  returnsCard: number;
  returnsNasiya: number;
  expectedCash: number;
  expectedCard: number;
  netNasiya: number;
  salesCount: number;
  returnsCount: number;
}

export function computeShiftBreakdown(
  shift: Shift,
  shiftSales: Sale[],
  shiftReturns: ReturnRecord[]
): ShiftBreakdown {
  let cashSales = 0;
  let cardSales = 0;
  let nasiyaSales = 0;

  for (const s of shiftSales) {
    if (s.payment_method === 'NAQD') {
      cashSales += s.total_amount;
    } else if (s.payment_method === 'KARTA') {
      cardSales += s.total_amount;
    } else if (s.payment_method === 'NASIYA') {
      cashSales += s.paid_amount;
      nasiyaSales += s.debt_amount;
    }
  }

  let returnsCash = 0;
  let returnsCard = 0;
  let returnsNasiya = 0;

  for (const r of shiftReturns) {
    if (r.refund_method === 'NAQD') returnsCash += r.total_return_amount;
    else if (r.refund_method === 'KARTA') returnsCard += r.total_return_amount;
    else if (r.refund_method === 'NASIYA_REDUCTION') returnsNasiya += r.total_return_amount;
  }

  const debtCollectionsCash = roundMoney(shift.debt_collections_cash);
  const debtCollectionsCard = roundMoney(shift.debt_collections_card);

  const expectedCash = roundMoney(
    shift.opening_cash + cashSales + debtCollectionsCash - returnsCash
  );
  const expectedCard = roundMoney(cardSales + debtCollectionsCard - returnsCard);
  const netNasiya = roundMoney(nasiyaSales - returnsNasiya);

  return {
    openingCash: roundMoney(shift.opening_cash),
    cashSales: roundMoney(cashSales),
    cardSales: roundMoney(cardSales),
    nasiyaSales: roundMoney(nasiyaSales),
    debtCollectionsCash,
    debtCollectionsCard,
    returnsCash: roundMoney(returnsCash),
    returnsCard: roundMoney(returnsCard),
    returnsNasiya: roundMoney(returnsNasiya),
    expectedCash,
    expectedCard,
    netNasiya,
    salesCount: shiftSales.length,
    returnsCount: shiftReturns.length,
  };
}

export function buildZReportText(params: {
  storeName: string;
  shift: Shift;
  breakdown: ShiftBreakdown;
  actualCash: number;
  actualCard: number;
  closedAt: string;
  closedBy: string;
  discrepancyNote?: string;
}): string {
  const cashDiff = roundMoney(params.actualCash - params.breakdown.expectedCash);
  const cardDiff = roundMoney(params.actualCard - params.breakdown.expectedCard);

  const diffLabel = (diff: number) => {
    if (diff === 0) return "To'g'ri (0 so'm)";
    return diff > 0
      ? `Ortiqcha (+${formatUZS(diff)})`
      : `Kamomad (${formatUZS(diff)})`;
  };

  const lines = [
    `Z-HISOBOT — ${params.storeName}`,
    `Smena: ${params.shift.shift_number}`,
    `Ochilgan: ${formatDateTime(params.shift.opened_at)} (${params.shift.opened_by})`,
    `Yopilgan: ${formatDateTime(params.closedAt)} (${params.closedBy})`,
    `--------------------------------`,
    `Cheklar soni: ${params.breakdown.salesCount} ta | Vozvrat: ${params.breakdown.returnsCount} ta`,
    `Boshlang'ich naqd: ${formatUZS(params.breakdown.openingCash)}`,
    `Naqd savdo: ${formatUZS(params.breakdown.cashSales)}`,
    `Naqd qarz to'lovlari: ${formatUZS(params.breakdown.debtCollectionsCash)}`,
    `Naqd vozvrat: -${formatUZS(params.breakdown.returnsCash)}`,
    `Kutilayotgan naqd: ${formatUZS(params.breakdown.expectedCash)}`,
    `Haqiqiy naqd: ${formatUZS(params.actualCash)}`,
    `Naqd farqi: ${diffLabel(cashDiff)}`,
    `--------------------------------`,
    `Karta savdo: ${formatUZS(params.breakdown.cardSales)}`,
    `Karta qarz to'lovlari: ${formatUZS(params.breakdown.debtCollectionsCard)}`,
    `Karta vozvrat: -${formatUZS(params.breakdown.returnsCard)}`,
    `Kutilayotgan karta: ${formatUZS(params.breakdown.expectedCard)}`,
    `Haqiqiy karta: ${formatUZS(params.actualCard)}`,
    `Karta farqi: ${diffLabel(cardDiff)}`,
    `--------------------------------`,
    `Nasiya savdo: ${formatUZS(params.breakdown.nasiyaSales)}`,
    `Nasiya vozvrat: -${formatUZS(params.breakdown.returnsNasiya)}`,
    `Jami nasiya: ${formatUZS(params.breakdown.netNasiya)}`,
  ];

  if (params.discrepancyNote?.trim()) {
    lines.push(`--------------------------------`);
    lines.push(`Tafovut izohi: ${params.discrepancyNote.trim()}`);
  }
  return lines.join('\n');
}

export async function closeShift(params: {
  shiftId: string;
  actualCash: number;
  actualCard: number;
  discrepancyNote: string;
  operatorName: string;
  operatorRole: UserRole;
}): Promise<Shift> {
  const settings = await getActiveSettings();
  const shift = await db.shifts.get(params.shiftId);
  if (!shift) throw new Error('Smena topilmadi');
  if (shift.status === 'CLOSED') throw new Error('Bu smena allaqachon yopilgan');

  const shiftSales = await db.sales.where('shift_id').equals(shift.id).toArray();
  const shiftReturns = await db.returns.where('shift_id').equals(shift.id).toArray();
  const breakdown = computeShiftBreakdown(shift, shiftSales, shiftReturns);

  const actualCash = roundMoney(Math.max(0, params.actualCash));
  const actualCard = roundMoney(Math.max(0, params.actualCard));
  const cashDifference = roundMoney(actualCash - breakdown.expectedCash);
  const cardDifference = roundMoney(actualCard - breakdown.expectedCard);

  if ((cashDifference !== 0 || cardDifference !== 0) && !params.discrepancyNote.trim()) {
    throw new Error('Kassada tafovut bor. Iltimos, sabab/izoh kiriting!');
  }

  const closedAt = new Date().toISOString();
  const reportText = buildZReportText({
    storeName: settings.store_name,
    shift,
    breakdown,
    actualCash,
    actualCard,
    closedAt,
    closedBy: params.operatorName,
    discrepancyNote: params.discrepancyNote,
  });

  const updatedShift: Shift = {
    ...shift,
    status: 'CLOSED',
    closed_at: closedAt,
    closed_by: params.operatorName,
    expected_cash: breakdown.expectedCash,
    actual_cash: actualCash,
    cash_difference: cashDifference,
    expected_card: breakdown.expectedCard,
    actual_card: actualCard,
    card_difference: cardDifference,
    nasiya_sales_total: breakdown.netNasiya,
    returns_cash_total: breakdown.returnsCash,
    returns_card_total: breakdown.returnsCard,
    returns_nasiya_total: breakdown.returnsNasiya,
    discrepancy_note: params.discrepancyNote.trim() || undefined,
    closed_report_text: reportText,
    updated_at: closedAt,
    synced: false,
  };

  await db.transaction('rw', [db.shifts, db.audit_logs, db.sync_queue], async () => {
    await db.shifts.put(updatedShift);
    await enqueueSync('shifts', updatedShift.id, 'UPSERT', updatedShift);
    await logAudit({
      store_id: settings.store_id,
      action: 'SHIFT_CLOSED',
      entity_type: 'shifts',
      entity_id: updatedShift.id,
      details: `${updatedShift.shift_number} yopildi. Kutilgan naqd: ${formatUZS(breakdown.expectedCash)}, Haqiqiy: ${formatUZS(actualCash)}, Farq: ${formatUZS(cashDifference)}`,
      operator_name: params.operatorName,
      operator_role: params.operatorRole,
    });
  });

  triggerBackgroundSync();
  return updatedShift;
}

export async function createProductWithOptionalStock(params: {
  name: string;
  barcode: string;
  category: string;
  unit: UnitType;
  cost_price: number;
  sell_price: number;
  min_stock_alert: number;
  is_quick_item: boolean;
  initial_stock: number;
  note?: string;
  operator_name: string;
  operator_role: UserRole;
}): Promise<Product> {
  if (!canEditPrices(params.operator_role)) {
    await assertOwnerOrLog(
      params.operator_role,
      params.operator_name,
      "Yangi tovar qo'shish",
      'products',
      'new'
    );
  }

  const trimmedName = params.name.trim();
  const trimmedBarcode = normalizeBarcode(params.barcode);
  if (!trimmedName) throw new Error('Tovar nomi kiritilishi shart');
  if (params.sell_price < 0 || params.cost_price < 0) {
    throw new Error("Narx manfiy bo'lishi mumkin emas");
  }

  if (trimmedBarcode) {
    const duplicate = await db.products.where('barcode').equals(trimmedBarcode).first();
    if (duplicate && duplicate.is_active) {
      throw new Error(`Bu shtrix-kod allaqachon mavjud: ${duplicate.name}`);
    }
  }

  const settings = await getActiveSettings();
  const now = new Date().toISOString();
  const product: Product = {
    id: generateId(),
    store_id: settings.store_id,
    name: trimmedName,
    barcode: trimmedBarcode,
    category: params.category.trim() || 'Boshqa',
    unit: params.unit,
    cost_price: roundMoney(params.cost_price),
    sell_price: roundMoney(params.sell_price),
    min_stock_alert: roundQty(Math.max(0, params.min_stock_alert)),
    is_quick_item: params.is_quick_item,
    is_active: true,
    created_at: now,
    updated_at: now,
    synced: false,
  };

  const initialQty = roundQty(Math.max(0, params.initial_stock));

  await db.transaction('rw', [db.products, db.stock_movements, db.sync_queue], async () => {
    await db.products.add(product);
    await enqueueSync('products', product.id, 'UPSERT', product);

    if (initialQty > 0) {
      const movement: StockMovement = {
        id: generateId(),
        store_id: settings.store_id,
        product_id: product.id,
        type: 'IN',
        quantity: initialQty,
        unit_cost_price: product.cost_price,
        unit_sell_price: product.sell_price,
        total_amount: roundMoney(initialQty * product.cost_price),
        reference_id: 'NEW-PRODUCT',
        note: params.note?.trim() || "Yangi tovar boshlang'ich kirimi",
        operator_name: params.operator_name,
        operator_role: params.operator_role,
        created_at: now,
        updated_at: now,
        synced: false,
      };
      await db.stock_movements.add(movement);
      await enqueueSync('stock_movements', movement.id, 'UPSERT', movement);
    }
  });

  triggerBackgroundSync();
  return product;
}

export async function updateProductAndPrice(params: {
  productId: string;
  name: string;
  barcode: string;
  category: string;
  unit: UnitType;
  cost_price: number;
  sell_price: number;
  min_stock_alert: number;
  is_quick_item: boolean;
  is_active: boolean;
  operator_name: string;
  operator_role: UserRole;
}): Promise<Product> {
  if (!canEditPrices(params.operator_role)) {
    await assertOwnerOrLog(
      params.operator_role,
      params.operator_name,
      'Tovar/narx tahrirlash',
      'products',
      params.productId
    );
  }

  const existing = await db.products.get(params.productId);
  if (!existing) throw new Error('Tovar topilmadi');

  const trimmedBarcode = normalizeBarcode(params.barcode);
  if (trimmedBarcode && trimmedBarcode !== existing.barcode) {
    const dup = await db.products.where('barcode').equals(trimmedBarcode).first();
    if (dup && dup.id !== existing.id && dup.is_active) {
      throw new Error(`Bu shtrix-kod boshqa tovarda mavjud: ${dup.name}`);
    }
  }

  const newCost = roundMoney(Math.max(0, params.cost_price));
  const newSell = roundMoney(Math.max(0, params.sell_price));
  const priceChanged = newCost !== existing.cost_price || newSell !== existing.sell_price;
  const now = new Date().toISOString();

  const updated: Product = {
    ...existing,
    name: params.name.trim() || existing.name,
    barcode: trimmedBarcode,
    category: params.category.trim() || 'Boshqa',
    unit: params.unit,
    cost_price: newCost,
    sell_price: newSell,
    min_stock_alert: roundQty(Math.max(0, params.min_stock_alert)),
    is_quick_item: params.is_quick_item,
    is_active: params.is_active,
    updated_at: now,
    synced: false,
  };

  await db.transaction('rw', [db.products, db.audit_logs, db.sync_queue], async () => {
    await db.products.put(updated);
    await enqueueSync('products', updated.id, 'UPSERT', updated);
    if (priceChanged) {
      await logAudit({
        action: 'PRICE_CHANGE',
        entity_type: 'products',
        entity_id: updated.id,
        details: `${updated.name}: Kelish ${formatUZS(existing.cost_price)} -> ${formatUZS(newCost)}, Sotish ${formatUZS(existing.sell_price)} -> ${formatUZS(newSell)}`,
        operator_name: params.operator_name,
        operator_role: params.operator_role,
      });
    }
  });

  triggerBackgroundSync();
  return updated;
}

export async function restockProduct(params: {
  productId: string;
  quantity: number;
  newCostPrice?: number;
  newSellPrice?: number;
  note: string;
  operator_name: string;
  operator_role: UserRole;
  operator_permissions?: PermissionKey[];
}): Promise<void> {
  if (!canAdjustStockOrRestock(params.operator_role, params.operator_permissions)) {
    await assertOwnerOrLog(
      params.operator_role,
      params.operator_name,
      'Omborga kirim qilish',
      'products',
      params.productId
    );
  }

  const qty = roundQty(params.quantity);
  if (qty <= 0) throw new Error("Kirim miqdori 0 dan katta bo'lishi kerak");

  const product = await db.products.get(params.productId);
  if (!product) throw new Error('Tovar topilmadi');

  const settings = await getActiveSettings();
  const now = new Date().toISOString();
  const cost =
    params.newCostPrice !== undefined
      ? roundMoney(Math.max(0, params.newCostPrice))
      : product.cost_price;
  const sell =
    params.newSellPrice !== undefined
      ? roundMoney(Math.max(0, params.newSellPrice))
      : product.sell_price;
  const priceChanged = cost !== product.cost_price || sell !== product.sell_price;

  await db.transaction(
    'rw',
    [db.products, db.stock_movements, db.audit_logs, db.sync_queue],
    async () => {
      if (priceChanged) {
        const updatedProduct: Product = {
          ...product,
          cost_price: cost,
          sell_price: sell,
          updated_at: now,
          synced: false,
        };
        await db.products.put(updatedProduct);
        await enqueueSync('products', updatedProduct.id, 'UPSERT', updatedProduct);
        await logAudit({
          action: 'PRICE_CHANGE',
          entity_type: 'products',
          entity_id: product.id,
          details: `${product.name} kirimda narx yangilandi: Kelish ${formatUZS(product.cost_price)} -> ${formatUZS(cost)}, Sotish ${formatUZS(product.sell_price)} -> ${formatUZS(sell)}`,
          operator_name: params.operator_name,
          operator_role: params.operator_role,
        });
      }

      const movement: StockMovement = {
        id: generateId(),
        store_id: product.store_id ?? settings.store_id,
        product_id: product.id,
        type: 'IN',
        quantity: qty,
        unit_cost_price: cost,
        unit_sell_price: sell,
        total_amount: roundMoney(qty * cost),
        reference_id: 'RESTOCK',
        note: params.note.trim() || 'Omborga kirim',
        operator_name: params.operator_name,
        operator_role: params.operator_role,
        created_at: now,
        updated_at: now,
        synced: false,
      };
      await db.stock_movements.add(movement);
      await enqueueSync('stock_movements', movement.id, 'UPSERT', movement);
    }
  );

  triggerBackgroundSync();
}

export async function adjustProductStock(params: {
  productId: string;
  targetStock: number;
  note: string;
  operator_name: string;
  operator_role: UserRole;
  operator_permissions?: PermissionKey[];
}): Promise<void> {
  if (!canAdjustStockOrRestock(params.operator_role, params.operator_permissions)) {
    await assertOwnerOrLog(
      params.operator_role,
      params.operator_name,
      "Qoldiqni to'g'irlash",
      'products',
      params.productId
    );
  }

  const product = await db.products.get(params.productId);
  if (!product) throw new Error('Tovar topilmadi');

  const currentStock = await getProductStock(product.id);
  const target = roundQty(Math.max(0, params.targetStock));
  const delta = roundQty(target - currentStock);

  if (delta === 0) throw new Error("Qoldiq o'zgarmagan");
  if (!params.note.trim()) throw new Error("Qoldiqni to'g'irlash sababi kiritilishi shart");

  const settings = await getActiveSettings();
  const now = new Date().toISOString();
  await db.transaction('rw', [db.stock_movements, db.audit_logs, db.sync_queue], async () => {
    const movement: StockMovement = {
      id: generateId(),
      store_id: product.store_id ?? settings.store_id,
      product_id: product.id,
      type: 'ADJUSTMENT',
      quantity: delta,
      unit_cost_price: product.cost_price,
      unit_sell_price: product.sell_price,
      total_amount: roundMoney(Math.abs(delta) * product.cost_price),
      reference_id: 'ADJUSTMENT',
      note: params.note.trim(),
      operator_name: params.operator_name,
      operator_role: params.operator_role,
      created_at: now,
      updated_at: now,
      synced: false,
    };
    await db.stock_movements.add(movement);
    await enqueueSync('stock_movements', movement.id, 'UPSERT', movement);
    await logAudit({
      action: 'STOCK_ADJUSTMENT',
      entity_type: 'products',
      entity_id: product.id,
      details: `${product.name}: ${formatNumber(currentStock)} -> ${formatNumber(target)} ${product.unit} (${delta > 0 ? '+' : ''}${formatNumber(delta)}). Izoh: ${params.note.trim()}`,
      operator_name: params.operator_name,
      operator_role: params.operator_role,
    });
  });

  triggerBackgroundSync();
}

export interface CartCheckoutItem {
  product: Product;
  quantity: number;
  discount_amount: number;
}

export interface ExecuteSaleInput {
  items: CartCheckoutItem[];
  orderDiscount: number;
  paymentMethod: PaymentMethod;
  tenderedCash?: number;
  upfrontCashForNasiya?: number;
  customerId?: string;
  newCustomer?: {
    full_name: string;
    phone: string;
    due_date?: string;
    note?: string;
  };
  operatorName: string;
  operatorRole: UserRole;
}

export async function executeSale(input: ExecuteSaleInput): Promise<Sale> {
  if (input.items.length === 0) {
    throw new Error("Savat bo'sh!");
  }

  const openShift = await getOpenShift();
  if (!openShift) {
    throw new Error("Faol smena ochilmagan! Avval Smena bo'limidan smenani oching.");
  }

  const settings = await getActiveSettings();
  const now = new Date().toISOString();
  let createdSale: Sale | null = null;

  await db.transaction(
    'rw',
    [db.products, db.stock_movements, db.sales, db.customers_debts, db.shifts, db.sync_queue],
    async () => {
      const allMovements = await db.stock_movements.toArray();
      const stockMap = computeStockMap(allMovements);

      const saleItems: SaleItem[] = [];
      let subtotal = 0;
      let itemDiscounts = 0;

      for (const line of input.items) {
        const freshProduct = await db.products.get(line.product.id);
        if (!freshProduct || !freshProduct.is_active) {
          throw new Error(`Tovar topilmadi yoki faol emas: ${line.product.name}`);
        }
        const qty = roundQty(line.quantity);
        if (qty <= 0) {
          throw new Error(`Noto'g'ri miqdor: ${freshProduct.name}`);
        }
        const available = stockMap.get(freshProduct.id) ?? 0;
        if (!settings.allow_zero_stock_sale && available < qty) {
          throw new Error(
            `Omborda yetarli qoldiq yo'q: ${freshProduct.name} (Mavjud: ${formatNumber(available)} ${freshProduct.unit})`
          );
        }

        const grossLine = roundMoney(qty * freshProduct.sell_price);
        const lineDisc = Math.min(grossLine, Math.max(0, roundMoney(line.discount_amount)));
        const lineTotal = roundMoney(grossLine - lineDisc);

        subtotal += grossLine;
        itemDiscounts += lineDisc;

        saleItems.push({
          product_id: freshProduct.id,
          name: freshProduct.name,
          barcode: freshProduct.barcode,
          unit: freshProduct.unit,
          quantity: qty,
          returned_qty: 0,
          cost_price: freshProduct.cost_price,
          sell_price: freshProduct.sell_price,
          discount_amount: lineDisc,
          line_total: lineTotal,
        });
      }

      const afterItemDiscounts = roundMoney(subtotal - itemDiscounts);
      const orderDisc = Math.min(afterItemDiscounts, Math.max(0, roundMoney(input.orderDiscount)));
      const discountTotal = roundMoney(itemDiscounts + orderDisc);
      const totalAmount = roundMoney(afterItemDiscounts - orderDisc);

      if (orderDisc > 0 && afterItemDiscounts > 0) {
        let distributed = 0;
        for (let i = 0; i < saleItems.length; i++) {
          const item = saleItems[i];
          const share =
            i === saleItems.length - 1
              ? orderDisc - distributed
              : roundMoney((item.line_total / afterItemDiscounts) * orderDisc);
          distributed += share;
          item.discount_amount = roundMoney(item.discount_amount + share);
          item.line_total = roundMoney(Math.max(0, item.line_total - share));
        }
      }

      let paidAmount = totalAmount;
      let debtAmount = 0;
      let customerId: string | undefined;
      let customerName: string | undefined;
      let customerPhone: string | undefined;
      let customerToEnqueue: CustomerDebt | null = null;

      if (input.paymentMethod === 'NAQD') {
        const tendered = roundMoney(input.tenderedCash ?? totalAmount);
        if (tendered < totalAmount) {
          throw new Error("Olingan naqd pul jami summadan kam!");
        }
        paidAmount = totalAmount;
        debtAmount = 0;
      } else if (input.paymentMethod === 'KARTA') {
        paidAmount = totalAmount;
        debtAmount = 0;
      } else if (input.paymentMethod === 'NASIYA') {
        const upfront = Math.min(
          totalAmount,
          Math.max(0, roundMoney(input.upfrontCashForNasiya ?? 0))
        );
        paidAmount = upfront;
        debtAmount = roundMoney(totalAmount - upfront);

        if (input.customerId) {
          const existingCustomer = await db.customers_debts.get(input.customerId);
          if (!existingCustomer) throw new Error('Tanlangan mijoz topilmadi');
          customerId = existingCustomer.id;
          customerName = existingCustomer.full_name;
          customerPhone = existingCustomer.phone;

          if (debtAmount > 0) {
            const updatedCustomer: CustomerDebt = {
              ...existingCustomer,
              total_debt: roundMoney(existingCustomer.total_debt + debtAmount),
              history: [
                {
                  id: generateId(),
                  type: 'DEBT_ADDED',
                  amount: debtAmount,
                  note: 'Nasiya savdo',
                  operator_name: input.operatorName,
                  created_at: now,
                },
                ...existingCustomer.history,
              ],
              updated_at: now,
              synced: false,
            };
            await db.customers_debts.put(updatedCustomer);
            customerToEnqueue = updatedCustomer;
          }
        } else if (input.newCustomer && input.newCustomer.full_name.trim()) {
          const newDebtor: CustomerDebt = {
            id: generateId(),
            store_id: settings.store_id,
            full_name: input.newCustomer.full_name.trim(),
            phone: input.newCustomer.phone.trim(),
            total_debt: debtAmount,
            due_date: input.newCustomer.due_date || undefined,
            note: input.newCustomer.note?.trim() || '',
            history:
              debtAmount > 0
                ? [
                    {
                      id: generateId(),
                      type: 'DEBT_ADDED',
                      amount: debtAmount,
                      note: 'Nasiya savdo',
                      operator_name: input.operatorName,
                      created_at: now,
                    },
                  ]
                : [],
            updated_at: now,
            synced: false,
          };
          await db.customers_debts.add(newDebtor);
          customerToEnqueue = newDebtor;
          customerId = newDebtor.id;
          customerName = newDebtor.full_name;
          customerPhone = newDebtor.phone;
        } else {
          throw new Error('Nasiya savdo uchun mijozni tanlang yoki kiriting!');
        }
      }

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const todaySalesCount = await db.sales
        .where('created_at')
        .aboveOrEqual(todayStart.toISOString())
        .count();

      const saleId = generateId();
      const receiptNumber = generateDocNumber('CHK', todaySalesCount + 1);

      if (customerToEnqueue) {
        if (customerToEnqueue.history.length > 0 && debtAmount > 0) {
          customerToEnqueue.history[0].note = `Chek: ${receiptNumber}`;
          await db.customers_debts.put(customerToEnqueue);
        }
        await enqueueSync('customers_debts', customerToEnqueue.id, 'UPSERT', customerToEnqueue);
      }

      const sale: Sale = {
        id: saleId,
        store_id: settings.store_id,
        receipt_number: receiptNumber,
        shift_id: openShift.id,
        items: saleItems,
        subtotal_amount: roundMoney(subtotal),
        discount_total: discountTotal,
        total_amount: totalAmount,
        paid_amount: paidAmount,
        debt_amount: debtAmount,
        payment_method: input.paymentMethod,
        customer_id: customerId,
        customer_name: customerName,
        customer_phone: customerPhone,
        status: 'COMPLETED',
        operator_name: input.operatorName,
        operator_role: input.operatorRole,
        created_at: now,
        updated_at: now,
        synced: false,
      };

      await db.sales.add(sale);
      await enqueueSync('sales', sale.id, 'UPSERT', sale);

      for (const item of saleItems) {
        const movement: StockMovement = {
          id: generateId(),
          store_id: settings.store_id,
          product_id: item.product_id,
          type: 'OUT',
          quantity: -item.quantity,
          unit_cost_price: item.cost_price,
          unit_sell_price: item.sell_price,
          total_amount: item.line_total,
          reference_id: receiptNumber,
          note: `Sotuv (${receiptNumber})`,
          operator_name: input.operatorName,
          operator_role: input.operatorRole,
          created_at: now,
          updated_at: now,
          synced: false,
        };
        await db.stock_movements.add(movement);
        await enqueueSync('stock_movements', movement.id, 'UPSERT', movement);
      }

      const freshShift = await db.shifts.get(openShift.id);
      if (freshShift) {
        const updatedShift: Shift = {
          ...freshShift,
          expected_cash:
            input.paymentMethod === 'NAQD'
              ? roundMoney(freshShift.expected_cash + totalAmount)
              : input.paymentMethod === 'NASIYA'
                ? roundMoney(freshShift.expected_cash + paidAmount)
                : freshShift.expected_cash,
          expected_card:
            input.paymentMethod === 'KARTA'
              ? roundMoney(freshShift.expected_card + totalAmount)
              : freshShift.expected_card,
          nasiya_sales_total:
            input.paymentMethod === 'NASIYA'
              ? roundMoney(freshShift.nasiya_sales_total + debtAmount)
              : freshShift.nasiya_sales_total,
          updated_at: now,
          synced: false,
        };
        await db.shifts.put(updatedShift);
        await enqueueSync('shifts', updatedShift.id, 'UPSERT', updatedShift);
      }

      createdSale = sale;
    }
  );

  if (!createdSale) {
    throw new Error('Sotuvni saqlashda xatolik yuz berdi');
  }

  triggerBackgroundSync();
  return createdSale;
}

export async function createReturn(params: {
  saleId: string;
  itemsToReturn: Array<{ product_id: string; quantity: number }>;
  refundMethod: RefundMethod;
  reason: ReturnReason;
  note: string;
  operatorName: string;
  operatorRole: UserRole;
}): Promise<ReturnRecord> {
  const openShift = await getOpenShift();
  if (!openShift) {
    throw new Error('Vozvrat uchun avval faol smenani oching!');
  }

  const validLines = params.itemsToReturn.filter((i) => roundQty(i.quantity) > 0);
  if (validLines.length === 0) {
    throw new Error('Qaytariladigan mahsulot miqdorini kiriting');
  }

  const settings = await getActiveSettings();
  const now = new Date().toISOString();
  let createdReturn: ReturnRecord | null = null;

  await db.transaction(
    'rw',
    [db.sales, db.returns, db.stock_movements, db.customers_debts, db.shifts, db.audit_logs, db.sync_queue],
    async () => {
      const sale = await db.sales.get(params.saleId);
      if (!sale) throw new Error('Asl chek topilmadi');
      if (sale.status === 'FULL_RETURN') {
        throw new Error('Bu chekdagi barcha mahsulotlar allaqachon qaytarilgan');
      }

      if (params.refundMethod === 'NASIYA_REDUCTION' && !sale.customer_id) {
        throw new Error("Nasiya kamaytirish faqat nasiyaga olingan chek uchun qo'llanadi");
      }

      const returnItems: ReturnItem[] = [];
      let totalReturnAmount = 0;
      const updatedSaleItems = sale.items.map((item) => ({ ...item }));

      for (const req of validLines) {
        const saleItem = updatedSaleItems.find((i) => i.product_id === req.product_id);
        if (!saleItem) throw new Error('Mahsulot chekda topilmadi');

        const returnQty = roundQty(req.quantity);
        const remainingQty = roundQty(saleItem.quantity - saleItem.returned_qty);
        if (returnQty > remainingQty + 1e-6) {
          throw new Error(
            `${saleItem.name} uchun maksimal qaytarish miqdori: ${formatNumber(remainingQty)} ${saleItem.unit}`
          );
        }

        const effectiveUnitPrice =
          saleItem.quantity > 0 ? saleItem.line_total / saleItem.quantity : saleItem.sell_price;
        const lineTotal =
          Math.abs(returnQty - remainingQty) < 1e-6 && saleItem.returned_qty === 0
            ? saleItem.line_total
            : roundMoney(returnQty * effectiveUnitPrice);

        saleItem.returned_qty = roundQty(saleItem.returned_qty + returnQty);
        totalReturnAmount = roundMoney(totalReturnAmount + lineTotal);

        returnItems.push({
          product_id: saleItem.product_id,
          name: saleItem.name,
          unit: saleItem.unit,
          quantity: returnQty,
          unit_price: roundMoney(effectiveUnitPrice),
          line_total: lineTotal,
        });
      }

      const allReturned = updatedSaleItems.every((i) => i.returned_qty >= i.quantity - 1e-6);
      const newStatus = allReturned ? 'FULL_RETURN' : 'PARTIAL_RETURN';

      const updatedSale: Sale = {
        ...sale,
        items: updatedSaleItems,
        status: newStatus,
        updated_at: now,
        synced: false,
      };
      await db.sales.put(updatedSale);
      await enqueueSync('sales', updatedSale.id, 'UPSERT', updatedSale);

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const todayReturnsCount = await db.returns
        .where('created_at')
        .aboveOrEqual(todayStart.toISOString())
        .count();

      const returnNumber = generateDocNumber('VOZ', todayReturnsCount + 1);
      const retRecord: ReturnRecord = {
        id: generateId(),
        store_id: sale.store_id ?? settings.store_id,
        return_number: returnNumber,
        original_sale_id: sale.id,
        original_receipt_number: sale.receipt_number,
        shift_id: openShift.id,
        items: returnItems,
        total_return_amount: totalReturnAmount,
        refund_method: params.refundMethod,
        reason: params.reason,
        customer_id: sale.customer_id,
        note: params.note.trim(),
        operator_name: params.operatorName,
        operator_role: params.operatorRole,
        created_at: now,
        updated_at: now,
        synced: false,
      };

      await db.returns.add(retRecord);
      await enqueueSync('returns', retRecord.id, 'UPSERT', retRecord);

      for (const rItem of returnItems) {
        const origItem = sale.items.find((i) => i.product_id === rItem.product_id);
        const movement: StockMovement = {
          id: generateId(),
          store_id: sale.store_id ?? settings.store_id,
          product_id: rItem.product_id,
          type: 'RETURN_IN',
          quantity: rItem.quantity,
          unit_cost_price: origItem?.cost_price ?? 0,
          unit_sell_price: rItem.unit_price,
          total_amount: rItem.line_total,
          reference_id: returnNumber,
          note: `Vozvrat (${sale.receipt_number}) - ${params.reason}`,
          operator_name: params.operatorName,
          operator_role: params.operatorRole,
          created_at: now,
          updated_at: now,
          synced: false,
        };
        await db.stock_movements.add(movement);
        await enqueueSync('stock_movements', movement.id, 'UPSERT', movement);
      }

      if (params.refundMethod === 'NASIYA_REDUCTION' && sale.customer_id) {
        const customer = await db.customers_debts.get(sale.customer_id);
        if (customer) {
          const reduction = Math.min(customer.total_debt, totalReturnAmount);
          const updatedCustomer: CustomerDebt = {
            ...customer,
            total_debt: roundMoney(Math.max(0, customer.total_debt - reduction)),
            history: [
              {
                id: generateId(),
                type: 'RETURN_REDUCTION',
                amount: reduction,
                note: `Vozvrat (${returnNumber}) chek ${sale.receipt_number}`,
                operator_name: params.operatorName,
                created_at: now,
              },
              ...customer.history,
            ],
            updated_at: now,
            synced: false,
          };
          await db.customers_debts.put(updatedCustomer);
          await enqueueSync('customers_debts', updatedCustomer.id, 'UPSERT', updatedCustomer);
        }
      }

      const freshShift = await db.shifts.get(openShift.id);
      if (freshShift) {
        const updatedShift: Shift = {
          ...freshShift,
          expected_cash:
            params.refundMethod === 'NAQD'
              ? roundMoney(freshShift.expected_cash - totalReturnAmount)
              : freshShift.expected_cash,
          expected_card:
            params.refundMethod === 'KARTA'
              ? roundMoney(freshShift.expected_card - totalReturnAmount)
              : freshShift.expected_card,
          returns_cash_total:
            params.refundMethod === 'NAQD'
              ? roundMoney(freshShift.returns_cash_total + totalReturnAmount)
              : freshShift.returns_cash_total,
          returns_card_total:
            params.refundMethod === 'KARTA'
              ? roundMoney(freshShift.returns_card_total + totalReturnAmount)
              : freshShift.returns_card_total,
          returns_nasiya_total:
            params.refundMethod === 'NASIYA_REDUCTION'
              ? roundMoney(freshShift.returns_nasiya_total + totalReturnAmount)
              : freshShift.returns_nasiya_total,
          updated_at: now,
          synced: false,
        };
        await db.shifts.put(updatedShift);
        await enqueueSync('shifts', updatedShift.id, 'UPSERT', updatedShift);
      }

      await logAudit({
        action: 'RETURN_CREATED',
        entity_type: 'returns',
        entity_id: retRecord.id,
        details: `${returnNumber} (${sale.receipt_number}): ${formatUZS(totalReturnAmount)} (${params.refundMethod}, ${params.reason})`,
        operator_name: params.operatorName,
        operator_role: params.operatorRole,
      });

      createdReturn = retRecord;
    }
  );

  if (!createdReturn) {
    throw new Error('Vozvratni saqlashda xatolik yuz berdi');
  }

  triggerBackgroundSync();
  return createdReturn;
}

export async function recordDebtPayment(params: {
  customerId: string;
  amount: number;
  paymentMethod: DebtPaymentMethod;
  note: string;
  operatorName: string;
}): Promise<CustomerDebt> {
  const openShift = await getOpenShift();
  if (!openShift) {
    throw new Error("Qarz to'lovini qabul qilish uchun avval faol smenani oching!");
  }

  const payAmount = roundMoney(params.amount);
  if (payAmount <= 0) throw new Error("To'lov summasi 0 dan katta bo'lishi kerak");

  const now = new Date().toISOString();
  let updatedResult: CustomerDebt | null = null;

  await db.transaction('rw', [db.customers_debts, db.shifts, db.sync_queue], async () => {
    const customer = await db.customers_debts.get(params.customerId);
    if (!customer) throw new Error('Mijoz topilmadi');
    if (customer.total_debt <= 0) throw new Error("Bu mijozning qarzi yo'q");
    if (payAmount > customer.total_debt) {
      throw new Error(`To'lov summasi mavjud qarzdan (${formatUZS(customer.total_debt)}) oshib ketdi`);
    }

    const updatedCustomer: CustomerDebt = {
      ...customer,
      total_debt: roundMoney(customer.total_debt - payAmount),
      history: [
        {
          id: generateId(),
          type: 'PAYMENT',
          amount: payAmount,
          payment_method: params.paymentMethod,
          note: params.note.trim() || "Qarz so'ndirish",
          operator_name: params.operatorName,
          created_at: now,
        },
        ...customer.history,
      ],
      updated_at: now,
      synced: false,
    };

    await db.customers_debts.put(updatedCustomer);
    await enqueueSync('customers_debts', updatedCustomer.id, 'UPSERT', updatedCustomer);

    const freshShift = await db.shifts.get(openShift.id);
    if (freshShift) {
      const updatedShift: Shift = {
        ...freshShift,
        debt_collections_cash:
          params.paymentMethod === 'NAQD'
            ? roundMoney(freshShift.debt_collections_cash + payAmount)
            : freshShift.debt_collections_cash,
        debt_collections_card:
          params.paymentMethod === 'KARTA'
            ? roundMoney(freshShift.debt_collections_card + payAmount)
            : freshShift.debt_collections_card,
        expected_cash:
          params.paymentMethod === 'NAQD'
            ? roundMoney(freshShift.expected_cash + payAmount)
            : freshShift.expected_cash,
        expected_card:
          params.paymentMethod === 'KARTA'
            ? roundMoney(freshShift.expected_card + payAmount)
            : freshShift.expected_card,
        updated_at: now,
        synced: false,
      };
      await db.shifts.put(updatedShift);
      await enqueueSync('shifts', updatedShift.id, 'UPSERT', updatedShift);
    }

    updatedResult = updatedCustomer;
  });

  if (!updatedResult) throw new Error("Qarz to'lovini saqlashda xatolik");
  triggerBackgroundSync();
  return updatedResult;
}

export async function createManualDebtor(params: {
  full_name: string;
  phone: string;
  initial_debt: number;
  due_date?: string;
  note: string;
  operatorName: string;
}): Promise<CustomerDebt> {
  const name = params.full_name.trim();
  if (!name) throw new Error('Mijoz ismi kiritilishi shart');
  const settings = await getActiveSettings();
  const debt = roundMoney(Math.max(0, params.initial_debt));
  const now = new Date().toISOString();

  const debtor: CustomerDebt = {
    id: generateId(),
    store_id: settings.store_id,
    full_name: name,
    phone: params.phone.trim(),
    total_debt: debt,
    due_date: params.due_date || undefined,
    note: params.note.trim(),
    history:
      debt > 0
        ? [
            {
              id: generateId(),
              type: 'DEBT_ADDED',
              amount: debt,
              note: params.note.trim() || "Qo'lda kiritilgan qarz",
              operator_name: params.operatorName,
              created_at: now,
            },
          ]
        : [],
    updated_at: now,
    synced: false,
  };

  await db.transaction('rw', [db.customers_debts, db.sync_queue], async () => {
    await db.customers_debts.add(debtor);
    await enqueueSync('customers_debts', debtor.id, 'UPSERT', debtor);
  });
  triggerBackgroundSync();
  return debtor;
}

export type DuplicateStrategy = 'UPDATE_AND_RESTOCK' | 'SKIP' | 'CREATE_NEW';

export interface BulkImportRow {
  name: string;
  barcode: string;
  category: string;
  unit: UnitType;
  cost_price: number;
  sell_price: number;
  initial_stock: number;
  min_stock_alert: number;
}

export async function runBulkImportChunked(params: {
  rows: BulkImportRow[];
  strategy: DuplicateStrategy;
  operatorName: string;
  operatorRole: UserRole;
  onProgress: (processed: number, total: number) => void;
}): Promise<{ created: number; updated: number; skipped: number }> {
  if (!canBulkImport(params.operatorRole)) {
    await assertOwnerOrLog(
      params.operatorRole,
      params.operatorName,
      'Excel/CSV ommaviy import',
      'products',
      'bulk'
    );
  }

  const settings = await getActiveSettings();
  const total = params.rows.length;
  let created = 0;
  let updated = 0;
  let skipped = 0;

  const existingProducts = await db.products.toArray();
  const byBarcode = new Map<string, Product>();
  const byName = new Map<string, Product>();
  for (const p of existingProducts) {
    if (p.barcode) byBarcode.set(p.barcode, p);
    byName.set(p.name.toLowerCase(), p);
  }

  const CHUNK_SIZE = 200;
  for (let start = 0; start < total; start += CHUNK_SIZE) {
    const chunk = params.rows.slice(start, start + CHUNK_SIZE);
    const now = new Date().toISOString();

    await db.transaction('rw', [db.products, db.stock_movements, db.sync_queue], async () => {
      const newProducts: Product[] = [];
      const updatedProducts: Product[] = [];
      const newMovements: StockMovement[] = [];

      for (const row of chunk) {
        const cleanName = row.name.trim();
        if (!cleanName) {
          skipped++;
          continue;
        }
        const cleanBarcode = normalizeBarcode(row.barcode);
        const existing =
          (cleanBarcode ? byBarcode.get(cleanBarcode) : undefined) ??
          byName.get(cleanName.toLowerCase());

        if (existing && params.strategy === 'SKIP') {
          skipped++;
          continue;
        }

        if (existing && params.strategy === 'UPDATE_AND_RESTOCK') {
          const upd: Product = {
            ...existing,
            name: cleanName,
            category: row.category.trim() || existing.category,
            unit: row.unit,
            cost_price: roundMoney(Math.max(0, row.cost_price)),
            sell_price: roundMoney(Math.max(0, row.sell_price)),
            min_stock_alert: roundQty(Math.max(0, row.min_stock_alert)),
            is_active: true,
            updated_at: now,
            synced: false,
          };
          updatedProducts.push(upd);
          byName.set(cleanName.toLowerCase(), upd);
          if (cleanBarcode) byBarcode.set(cleanBarcode, upd);
          updated++;

          const addQty = roundQty(Math.max(0, row.initial_stock));
          if (addQty > 0) {
            newMovements.push({
              id: generateId(),
              store_id: settings.store_id,
              product_id: existing.id,
              type: 'IN',
              quantity: addQty,
              unit_cost_price: upd.cost_price,
              unit_sell_price: upd.sell_price,
              total_amount: roundMoney(addQty * upd.cost_price),
              reference_id: 'BULK-IMPORT',
              note: "Ommaviy import qoldiq qo'shildi",
              operator_name: params.operatorName,
              operator_role: params.operatorRole,
              created_at: now,
              updated_at: now,
              synced: false,
            });
          }
          continue;
        }

        const finalBarcode =
          existing && params.strategy === 'CREATE_NEW' && cleanBarcode
            ? `${cleanBarcode}-${Math.floor(Math.random() * 900 + 100)}`
            : cleanBarcode;

        const productId = generateId();
        const prod: Product = {
          id: productId,
          store_id: settings.store_id,
          name: cleanName,
          barcode: finalBarcode,
          category: row.category.trim() || 'Boshqa',
          unit: row.unit,
          cost_price: roundMoney(Math.max(0, row.cost_price)),
          sell_price: roundMoney(Math.max(0, row.sell_price)),
          min_stock_alert: roundQty(Math.max(0, row.min_stock_alert)),
          is_quick_item: false,
          is_active: true,
          created_at: now,
          updated_at: now,
          synced: false,
        };
        newProducts.push(prod);
        if (finalBarcode) byBarcode.set(finalBarcode, prod);
        byName.set(cleanName.toLowerCase(), prod);
        created++;

        const initQty = roundQty(Math.max(0, row.initial_stock));
        if (initQty > 0) {
          newMovements.push({
            id: generateId(),
            store_id: settings.store_id,
            product_id: productId,
            type: 'IN',
            quantity: initQty,
            unit_cost_price: prod.cost_price,
            unit_sell_price: prod.sell_price,
            total_amount: roundMoney(initQty * prod.cost_price),
            reference_id: 'BULK-IMPORT',
            note: "Ommaviy import boshlang'ich qoldiq",
            operator_name: params.operatorName,
            operator_role: params.operatorRole,
            created_at: now,
            updated_at: now,
            synced: false,
          });
        }
      }

      if (newProducts.length > 0) {
        await db.products.bulkAdd(newProducts);
        for (const p of newProducts) await enqueueSync('products', p.id, 'UPSERT', p);
      }
      if (updatedProducts.length > 0) {
        await db.products.bulkPut(updatedProducts);
        for (const p of updatedProducts) await enqueueSync('products', p.id, 'UPSERT', p);
      }
      if (newMovements.length > 0) {
        await db.stock_movements.bulkAdd(newMovements);
        for (const m of newMovements) await enqueueSync('stock_movements', m.id, 'UPSERT', m);
      }
    });

    params.onProgress(Math.min(start + chunk.length, total), total);
    await new Promise((r) => setTimeout(r, 10));
  }

  await logAudit({
    action: 'BULK_IMPORT',
    entity_type: 'products',
    entity_id: 'bulk',
    details: `Ommaviy import: ${created} ta yaratildi, ${updated} ta yangilandi, ${skipped} ta o'tkazib yuborildi`,
    operator_name: params.operatorName,
    operator_role: params.operatorRole,
  });

  triggerBackgroundSync();
  return { created, updated, skipped };
}

export function buildThermalReceiptText(params: {
  settings: AppSettings;
  sale: Sale;
  tenderedCash?: number;
}): string {
  const { settings, sale } = params;
  const lines: string[] = [settings.store_name.toUpperCase()];
  if (settings.store_address) lines.push(settings.store_address);
  if (settings.store_phone) lines.push(`Tel: ${settings.store_phone}`);
  lines.push('--------------------------------');
  lines.push(`Chek: ${sale.receipt_number}`);
  lines.push(`Sana: ${formatDateTime(sale.created_at)}`);
  lines.push(`Kassir: ${sale.operator_name}`);
  if (sale.customer_name) {
    lines.push(
      `Mijoz: ${sale.customer_name}${sale.customer_phone ? ` (${sale.customer_phone})` : ''}`
    );
  }
  lines.push('--------------------------------');

  for (const item of sale.items) {
    lines.push(`${item.name}`);
    lines.push(
      `  ${formatNumber(item.quantity)} ${item.unit} x ${formatUZS(item.sell_price)} = ${formatUZS(item.line_total)}`
    );
    if (item.discount_amount > 0) {
      lines.push(`  Chegirma: -${formatUZS(item.discount_amount)}`);
    }
  }

  lines.push('--------------------------------');
  if (sale.discount_total > 0) {
    lines.push(`Jami (chegirmasiz): ${formatUZS(sale.subtotal_amount)}`);
    lines.push(`Chegirma: -${formatUZS(sale.discount_total)}`);
  }
  lines.push(`TO'LOV JAMI: ${formatUZS(sale.total_amount)}`);

  const methodLabel =
    sale.payment_method === 'NAQD'
      ? 'Naqd pul'
      : sale.payment_method === 'KARTA'
        ? 'Plastik karta'
        : 'Nasiya (Qarz)';
  lines.push(`To'lov turi: ${methodLabel}`);

  if (
    sale.payment_method === 'NAQD' &&
    params.tenderedCash &&
    params.tenderedCash >= sale.total_amount
  ) {
    lines.push(`Berildi: ${formatUZS(params.tenderedCash)}`);
    lines.push(`Qaytim: ${formatUZS(params.tenderedCash - sale.total_amount)}`);
  }
  if (sale.payment_method === 'NASIYA') {
    if (sale.paid_amount > 0) lines.push(`Oldindan to'lov: ${formatUZS(sale.paid_amount)}`);
    lines.push(`Qarzga yozildi: ${formatUZS(sale.debt_amount)}`);
  }

  lines.push('--------------------------------');
  if (settings.receipt_footer) lines.push(settings.receipt_footer);
  return lines.join('\n');
}

export async function exportFullBackupJson(
  operatorRole: UserRole,
  operatorName: string
): Promise<string> {
  if (!canManageSettingsAndBackup(operatorRole)) {
    await assertOwnerOrLog(operatorRole, operatorName, 'JSON zaxira yuklash', 'backup', 'all');
  }

  const now = new Date().toISOString();
  const settings = await getActiveSettings();
  await db.app_settings.put({ ...settings, last_backup_at: now });

  const dump = {
    app: 'SavdoFlow',
    version: 2,
    exported_at: now,
    data: {
      stores: await db.stores.toArray(),
      users: await db.users.toArray(),
      products: await db.products.toArray(),
      stock_movements: await db.stock_movements.toArray(),
      sales: await db.sales.toArray(),
      returns: await db.returns.toArray(),
      customers_debts: await db.customers_debts.toArray(),
      shifts: await db.shifts.toArray(),
      audit_logs: await db.audit_logs.toArray(),
      app_settings: await db.app_settings.toArray(),
    },
  };
  return JSON.stringify(dump, null, 2);
}

export async function restoreFullBackupJson(
  jsonText: string,
  operatorRole: UserRole,
  operatorName: string
): Promise<void> {
  if (!canManageSettingsAndBackup(operatorRole)) {
    await assertOwnerOrLog(
      operatorRole,
      operatorName,
      'JSON zaxiradan tiklash',
      'backup',
      'restore'
    );
  }

  let parsed: { app?: string; data?: Record<string, unknown[]> };
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("JSON fayl formati noto'g'ri");
  }

  if (parsed?.app !== 'SavdoFlow' || !parsed.data || !Array.isArray(parsed.data.products)) {
    throw new Error('Bu fayl SavdoFlow zaxira nusxasi emas');
  }

  const d = parsed.data;
  await db.transaction(
    'rw',
    [
      db.stores,
      db.users,
      db.products,
      db.stock_movements,
      db.sales,
      db.returns,
      db.customers_debts,
      db.shifts,
      db.audit_logs,
      db.app_settings,
      db.sync_queue,
    ],
    async () => {
      await Promise.all([
        db.stores.clear(),
        db.users.clear(),
        db.products.clear(),
        db.stock_movements.clear(),
        db.sales.clear(),
        db.returns.clear(),
        db.customers_debts.clear(),
        db.shifts.clear(),
        db.audit_logs.clear(),
        db.app_settings.clear(),
        db.sync_queue.clear(),
      ]);

      if (d.stores?.length) await db.stores.bulkAdd(d.stores as Store[]);
      if (d.users?.length) await db.users.bulkAdd(d.users as User[]);
      if (d.products?.length) await db.products.bulkAdd(d.products as Product[]);
      if (d.stock_movements?.length)
        await db.stock_movements.bulkAdd(d.stock_movements as StockMovement[]);
      if (d.sales?.length) await db.sales.bulkAdd(d.sales as Sale[]);
      if (d.returns?.length) await db.returns.bulkAdd(d.returns as ReturnRecord[]);
      if (d.customers_debts?.length)
        await db.customers_debts.bulkAdd(d.customers_debts as CustomerDebt[]);
      if (d.shifts?.length) await db.shifts.bulkAdd(d.shifts as Shift[]);
      if (d.audit_logs?.length) await db.audit_logs.bulkAdd(d.audit_logs as AuditLog[]);
      if (d.app_settings?.length)
        await db.app_settings.bulkAdd(d.app_settings as AppSettings[]);
    }
  );
}
