import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { decodeProtectedBlob, encodeProtectedBlob } from '../utils/auth';

const RUNTIME_CONFIG_KEY = 'savdoflow_cloud_cfg_v1';

interface StoredCloudConfig {
  url: string;
  anonKey: string;
}

function readEnvConfig(): StoredCloudConfig | null {
  const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (url && anonKey) return { url, anonKey };
  return null;
}

function readRuntimeConfig(): StoredCloudConfig | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(RUNTIME_CONFIG_KEY);
    if (!raw) return null;
    const decoded = decodeProtectedBlob(raw);
    if (!decoded) return null;
    const parsed = JSON.parse(decoded) as Partial<StoredCloudConfig>;
    if (parsed.url?.trim() && parsed.anonKey?.trim()) {
      return { url: parsed.url.trim(), anonKey: parsed.anonKey.trim() };
    }
    return null;
  } catch {
    return null;
  }
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function getActiveServerConfig(): {
  url: string;
  anonKey: string;
  source: 'env' | 'runtime' | 'none';
} {
  const envCfg = readEnvConfig();
  if (envCfg) return { ...envCfg, source: 'env' };
  const rtCfg = readRuntimeConfig();
  if (rtCfg) return { ...rtCfg, source: 'runtime' };
  return { url: '', anonKey: '', source: 'none' };
}

export function isSupabaseReady(): boolean {
  const cfg = getActiveServerConfig();
  return Boolean(cfg.url && cfg.anonKey);
}

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getActiveServerConfig();
  if (!cfg.url || !cfg.anonKey) {
    cachedClient = null;
    cachedSignature = '';
    return null;
  }
  const sig = `${cfg.url}::${cfg.anonKey}`;
  if (cachedClient && cachedSignature === sig) {
    return cachedClient;
  }
  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: false },
  });
  cachedSignature = sig;
  return cachedClient;
}

// Backwards-compatible exports
export const isSupabaseConfigured = isSupabaseReady();
export const supabase = getSupabaseClient();

export async function testSupabaseConnection(
  url: string,
  anonKey: string
): Promise<{ ok: boolean; message: string }> {
  const cleanUrl = url.trim().replace(/\/+$/, '');
  const cleanKey = anonKey.trim();
  if (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://')) {
    return { ok: false, message: "Server manzili https:// bilan boshlanishi kerak" };
  }
  if (cleanKey.length < 20) {
    return { ok: false, message: "Anon Key noto'g'ri ko'rinadi" };
  }

  try {
    const testClient = createClient(cleanUrl, cleanKey, {
      auth: { persistSession: false },
    });
    const { error } = await testClient.from('stores').select('id').limit(1);
    if (error) {
      if (error.message.includes('relation') || error.code === '42P01') {
        return {
          ok: false,
          message:
            "Serverga ulandi, lekin jadvallar topilmadi! Supabase SQL Editor'da supabase/schema.sql skriptini ishga tushiring.",
        };
      }
      return { ok: false, message: `Ulanish xatosi: ${error.message}` };
    }
    return { ok: true, message: 'PostgreSQL serveri bilan ulanish muvaffaqiyatli tasdiqlandi!' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Serverga ulanib bo'lmadi",
    };
  }
}

export function saveRuntimeServerConfig(url: string, anonKey: string): void {
  const payload = JSON.stringify({
    url: url.trim().replace(/\/+$/, ''),
    anonKey: anonKey.trim(),
  });
  localStorage.setItem(RUNTIME_CONFIG_KEY, encodeProtectedBlob(payload));
  cachedClient = null;
  cachedSignature = '';
}

export function clearRuntimeServerConfig(): void {
  localStorage.removeItem(RUNTIME_CONFIG_KEY);
  cachedClient = null;
  cachedSignature = '';
}
