import type { UnitType } from '../types/models';
import { normalizeBarcode } from '../utils/formatters';

export interface OnlineProductInfo {
  found: boolean;
  barcode: string;
  name?: string;
  category?: string;
  unit?: UnitType;
  source?: string;
}

const cache = new Map<string, OnlineProductInfo>();
const REQUEST_TIMEOUT_MS = 5500;

function inferUnit(qty?: string): UnitType {
  const s = (qty ?? '').toLowerCase();
  if (/\b\d+([.,]\d+)?\s*(l|ml|litr|л|мл)\b/.test(s)) return 'litr';
  if (/\b\d+([.,]\d+)?\s*(kg|кг)\b/.test(s)) return 'kg';
  if (/\b\d+([.,]\d+)?\s*(m|metr|метр)\b/.test(s)) return 'metr';
  return 'dona';
}

function mapCategory(raw?: string, fallback = 'Oziq-ovqat'): string {
  const c = (raw ?? '').toLowerCase();
  if (/beverage|drink|soda|juice|water|tea|coffee|напит|вода|сок|чай|кофе/.test(c)) {
    return 'Ichimliklar';
  }
  if (/dairy|milk|cheese|yogurt|butter|молоч|сыр|йогурт/.test(c)) {
    return 'Sut mahsulotlari';
  }
  if (/snack|sweet|chocolate|candy|biscuit|chips|слад|шоколад|печень/.test(c)) {
    return 'Shirinliklar';
  }
  if (/beauty|cosmetic|hygiene|soap|shampoo|шампунь|мыло/.test(c)) {
    return 'Gigiyena va kosmetika';
  }
  if (/clean|detergent|household|бытов|моющее/.test(c)) {
    return 'Maishiy kimyo';
  }
  return fallback;
}

function getConfiguredEndpoints(): Array<{ base: string; source: string; cat: string }> {
  const env = import.meta.env as Record<string, string | undefined>;
  const list: Array<{ base: string; source: string; cat: string }> = [];

  const foodBase = (env.VITE_FOOD_FACTS_API_URL ?? '').trim();
  if (foodBase) {
    list.push({ base: foodBase, source: 'Open Food Facts', cat: 'Oziq-ovqat' });
  }

  const beautyBase = (env.VITE_BEAUTY_FACTS_API_URL ?? '').trim();
  if (beautyBase) {
    list.push({ base: beautyBase, source: 'Open Beauty Facts', cat: 'Gigiyena va kosmetika' });
  }

  return list;
}

export function isBarcodeLookupConfigured(): boolean {
  return getConfiguredEndpoints().length > 0;
}

async function fetchJsonWithTimeout(url: string): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupBarcodeOnline(rawCode: string): Promise<OnlineProductInfo> {
  const barcode = normalizeBarcode(rawCode);
  if (barcode.length < 4) return { found: false, barcode };
  if (cache.has(barcode)) return cache.get(barcode)!;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { found: false, barcode };
  }

  const bases = getConfiguredEndpoints();
  if (bases.length === 0) {
    return { found: false, barcode };
  }

  for (const item of bases) {
    const separator = item.base.endsWith('/') ? '' : '/';
    const data = await fetchJsonWithTimeout(
      `${item.base}${separator}${encodeURIComponent(barcode)}.json`
    );
    const p = data?.product as Record<string, string | undefined> | undefined;
    if (data?.status !== 1 || !p) continue;

    const rawName = (p.product_name_uz || p.product_name_ru || p.product_name || '').trim();
    const brand = (p.brands ?? '').split(',')[0]?.trim() || '';
    const qty = (p.quantity ?? '').trim();
    const name = [
      brand && !rawName.toLowerCase().includes(brand.toLowerCase()) ? brand : '',
      rawName,
      qty,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    if (!name) continue;
    const found: OnlineProductInfo = {
      found: true,
      barcode,
      name,
      category: mapCategory(p.categories, item.cat),
      unit: inferUnit(qty),
      source: item.source,
    };
    cache.set(barcode, found);
    return found;
  }

  return { found: false, barcode };
}
