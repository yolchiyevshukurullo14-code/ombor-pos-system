export type UnitType = 'dona' | 'kg' | 'litr' | 'metr';
export type UserRole = 'OWNER' | 'OMBORCHI' | 'CASHIER' | 'LOADER';
export type EmployeeStatus = 'ACTIVE' | 'VACATION' | 'INACTIVE';
export type SalaryType = 'OYLIK' | 'KUNLIK' | 'SOATLIK';
export type PermissionKey =
  | 'pos'
  | 'inventory_view'
  | 'inventory_manage'
  | 'debts'
  | 'returns'
  | 'shift'
  | 'reports';
export type AppLanguage = 'uz' | 'ru' | 'en';
export type PaymentMethod = 'NAQD' | 'KARTA' | 'NASIYA';
export type DebtPaymentMethod = 'NAQD' | 'KARTA';
export type RefundMethod = 'NAQD' | 'KARTA' | 'NASIYA_REDUCTION';
export type ReturnReason =
  | 'Xato urildi'
  | 'Mijoz qaytardi'
  | 'Yaroqsiz/Buzilgan'
  | 'Boshqa';
export type SaleStatus = 'COMPLETED' | 'PARTIAL_RETURN' | 'FULL_RETURN';
export type StockMovementType = 'IN' | 'OUT' | 'RETURN_IN' | 'ADJUSTMENT';
export type ShiftStatus = 'OPEN' | 'CLOSED';
export type AuditAction =
  | 'SYSTEM_INITIALIZED'
  | 'USER_CHANGED'
  | 'PROFILE_UPDATED'
  | 'PRICE_CHANGE'
  | 'BULK_IMPORT'
  | 'RETURN_CREATED'
  | 'SHIFT_CLOSED'
  | 'ROLE_SWITCH'
  | 'UNAUTHORIZED_ACCESS'
  | 'STOCK_ADJUSTMENT';

export interface Store {
  id: string;
  name: string;
  phone: string;
  address: string;
  created_at: string;
  updated_at: string;
}

export interface User {
  id: string;
  store_id: string;
  full_name: string;
  username: string;
  password_hash: string;
  plain_password?: string;
  role: UserRole;
  phone?: string;
  department?: string;
  permissions?: PermissionKey[];
  hire_date?: string;
  salary_amount?: number;
  salary_type?: SalaryType;
  status?: EmployeeStatus;
  avatar_url?: string;
  last_login_at?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  synced: boolean;
}

export interface Product {
  id: string;
  store_id?: string;
  name: string;
  barcode: string;
  category: string;
  unit: UnitType;
  cost_price: number;
  sell_price: number;
  min_stock_alert: number;
  is_quick_item: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  synced: boolean;
}

export interface StockMovement {
  id: string;
  store_id?: string;
  product_id: string;
  type: StockMovementType;
  quantity: number;
  unit_cost_price: number;
  unit_sell_price: number;
  total_amount: number;
  reference_id: string;
  note: string;
  operator_name: string;
  operator_role: UserRole;
  created_at: string;
  updated_at?: string;
  synced: boolean;
}

export interface SaleItem {
  product_id: string;
  name: string;
  barcode: string;
  unit: UnitType;
  quantity: number;
  returned_qty: number;
  cost_price: number;
  sell_price: number;
  discount_amount: number;
  line_total: number;
}

export interface Sale {
  id: string;
  store_id?: string;
  receipt_number: string;
  shift_id: string;
  items: SaleItem[];
  subtotal_amount: number;
  discount_total: number;
  total_amount: number;
  paid_amount: number;
  debt_amount: number;
  payment_method: PaymentMethod;
  customer_id?: string;
  customer_name?: string;
  customer_phone?: string;
  status: SaleStatus;
  operator_name: string;
  operator_role: UserRole;
  created_at: string;
  updated_at?: string;
  synced: boolean;
}

export interface ReturnItem {
  product_id: string;
  name: string;
  unit: UnitType;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface ReturnRecord {
  id: string;
  store_id?: string;
  return_number: string;
  original_sale_id?: string;
  original_receipt_number: string;
  shift_id: string;
  items: ReturnItem[];
  total_return_amount: number;
  refund_method: RefundMethod;
  reason: ReturnReason;
  customer_id?: string;
  note: string;
  operator_name: string;
  operator_role: UserRole;
  created_at: string;
  updated_at?: string;
  synced: boolean;
}

export interface DebtHistoryEntry {
  id: string;
  type: 'DEBT_ADDED' | 'PAYMENT' | 'RETURN_REDUCTION';
  amount: number;
  payment_method?: DebtPaymentMethod;
  note: string;
  operator_name: string;
  created_at: string;
}

export interface CustomerDebt {
  id: string;
  store_id?: string;
  full_name: string;
  phone: string;
  total_debt: number;
  due_date?: string;
  note: string;
  history: DebtHistoryEntry[];
  updated_at: string;
  synced: boolean;
}

export interface Shift {
  id: string;
  store_id?: string;
  shift_number: string;
  status: ShiftStatus;
  opened_at: string;
  closed_at?: string;
  opened_by: string;
  closed_by?: string;
  opening_cash: number;
  expected_cash: number;
  actual_cash?: number;
  cash_difference?: number;
  expected_card: number;
  actual_card?: number;
  card_difference?: number;
  nasiya_sales_total: number;
  debt_collections_cash: number;
  debt_collections_card: number;
  returns_cash_total: number;
  returns_card_total: number;
  returns_nasiya_total: number;
  discrepancy_note?: string;
  closed_report_text?: string;
  updated_at?: string;
  synced?: boolean;
}

export interface AuditLog {
  id: string;
  store_id?: string;
  action: AuditAction;
  entity_type: string;
  entity_id: string;
  details: string;
  operator_name: string;
  operator_role: UserRole;
  created_at: string;
}

export type CurrencyCode = 'UZS' | 'USD' | 'RUB';
export type ReceiptPaperWidth = '58mm' | '80mm';

export interface AppSettings {
  id: 'default';
  store_id: string;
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
  active_operator_name: string;
  language?: AppLanguage;
  last_backup_at?: string;
  last_sync_at?: string;
  updated_at?: string;
}

export interface SyncQueueItem {
  id: string;
  table_name: string;
  record_id: string;
  operation: 'UPSERT' | 'DELETE';
  payload: string;
  created_at: string;
  attempts: number;
  last_error?: string;
}

export type PageRoute =
  | 'dashboard'
  | 'inventory'
  | 'pos'
  | 'employees'
  | 'debts'
  | 'returns'
  | 'shift'
  | 'settings';
