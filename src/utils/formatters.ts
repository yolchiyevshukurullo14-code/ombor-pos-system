export function formatUZS(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  const absStr = Math.abs(rounded).toString();
  const formatted = absStr.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${rounded < 0 ? '-' : ''}${formatted} so'm`;
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const isInt = Math.abs(value - Math.round(value)) < 1e-6;
  if (isInt) {
    const rounded = Math.round(value);
    const absStr = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${rounded < 0 ? '-' : ''}${absStr}`;
  }
  const fixed = Number(value.toFixed(3)).toString();
  const [intPart, decPart] = fixed.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return decPart ? `${formattedInt}.${decPart}` : formattedInt;
}

export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount);
}

export function roundQty(qty: number): number {
  if (!Number.isFinite(qty)) return 0;
  return Math.round(qty * 1000) / 1000;
}

export function formatDateTime(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function getTodayDateString(): string {
  const d = new Date();
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isTodayISO(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function generateDocNumber(prefix: 'CHK' | 'VOZ' | 'SMN', sequenceNumber: number): string {
  const d = new Date();
  const pad = (n: number, len = 2) => n.toString().padStart(len, '0');
  const datePart = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  return `${prefix}-${datePart}-${pad(sequenceNumber, 3)}`;
}

export function normalizeBarcode(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

export function generateEAN13Barcode(): string {
  // Internal store EAN-13 prefix 200 + 9 random digits + valid EAN-13 check digit
  const prefix = '200';
  let body = prefix;
  for (let i = 0; i < 9; i++) {
    body += Math.floor(Math.random() * 10).toString();
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(body[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${body}${checkDigit}`;
}

export function calcMarginPercent(costPrice: number, sellPrice: number): number {
  if (costPrice <= 0) return sellPrice > 0 ? 100 : 0;
  return Math.round(((sellPrice - costPrice) / costPrice) * 100);
}

export function isOverdueDate(dueDate?: string): boolean {
  if (!dueDate) return false;
  const today = getTodayDateString();
  return dueDate < today;
}
