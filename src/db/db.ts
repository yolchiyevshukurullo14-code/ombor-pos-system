import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  AuditLog,
  CustomerDebt,
  Product,
  ReturnRecord,
  Sale,
  Shift,
  StockMovement,
  Store,
  SyncQueueItem,
  User,
} from '../types/models';

const STORE_SCHEMA_V4 = {
  stores: 'id, name, updated_at',
  users: 'id, store_id, username, role, status, is_active, created_at, synced',
  products: 'id, store_id, barcode, name, category, is_quick_item, is_active, synced',
  stock_movements: 'id, store_id, product_id, type, reference_id, created_at, synced',
  sales: 'id, store_id, receipt_number, shift_id, payment_method, customer_id, status, created_at, synced',
  returns: 'id, store_id, return_number, original_sale_id, original_receipt_number, shift_id, created_at, synced',
  customers_debts: 'id, store_id, full_name, phone, total_debt, due_date, updated_at, synced',
  shifts: 'id, store_id, shift_number, status, opened_at, closed_at, synced',
  audit_logs: 'id, store_id, action, entity_type, entity_id, operator_role, created_at',
  app_settings: 'id, store_id',
  sync_queue: 'id, table_name, record_id, operation, created_at, attempts',
};

export class SavdoFlowDB extends Dexie {
  stores!: Table<Store, string>;
  users!: Table<User, string>;
  products!: Table<Product, string>;
  stock_movements!: Table<StockMovement, string>;
  sales!: Table<Sale, string>;
  returns!: Table<ReturnRecord, string>;
  customers_debts!: Table<CustomerDebt, string>;
  shifts!: Table<Shift, string>;
  audit_logs!: Table<AuditLog, string>;
  app_settings!: Table<AppSettings, string>;
  sync_queue!: Table<SyncQueueItem, string>;

  constructor() {
    super('SavdoFlowDB');
    this.version(1).stores({
      products: 'id, barcode, name, category, is_quick_item, is_active, synced',
      stock_movements: 'id, product_id, type, reference_id, created_at, synced',
      sales: 'id, receipt_number, shift_id, payment_method, customer_id, status, created_at, synced',
      returns: 'id, return_number, original_sale_id, original_receipt_number, shift_id, created_at, synced',
      customers_debts: 'id, full_name, phone, total_debt, due_date, updated_at, synced',
      shifts: 'id, shift_number, status, opened_at, closed_at',
      audit_logs: 'id, action, entity_type, entity_id, operator_role, created_at',
      app_settings: 'id',
      sync_queue: 'id, table_name, record_id, synced, created_at',
    });

    this.version(2).stores(STORE_SCHEMA_V4);
    this.version(3).stores(STORE_SCHEMA_V4);
    this.version(4).stores(STORE_SCHEMA_V4);
  }
}

export const db = new SavdoFlowDB();

export async function ensureDbReady(): Promise<void> {
  try {
    await db.open();
    const expectedStores = Object.keys(STORE_SCHEMA_V4);
    const existingStores = new Set(db.tables.map((t) => t.name));
    const missing = expectedStores.some((s) => !existingStores.has(s));
    if (missing) {
      db.close();
      await Dexie.delete('SavdoFlowDB');
      await db.open();
    }
  } catch {
    db.close();
    await Dexie.delete('SavdoFlowDB');
    await db.open();
  }
}
