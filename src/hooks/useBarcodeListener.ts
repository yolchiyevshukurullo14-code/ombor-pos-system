import { useEffect, useRef } from 'react';

export function playScanBeep(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480, ctx.currentTime);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 200);
  } catch {
    // Ignore audio context restriction errors
  }
}

export function vibrateScan(): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(100);
    }
  } catch {
    // Ignore vibration errors
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return false;
}

export function useBarcodeListener(
  onScan: (barcode: string) => void,
  enabled = true
): void {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    let buffer = '';
    let lastTime = 0;
    const MAX_INTERVAL_MS = 65;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) {
        buffer = '';
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const now = performance.now();
      if (now - lastTime > MAX_INTERVAL_MS) {
        buffer = '';
      }
      lastTime = now;

      if (e.key === 'Enter') {
        const trimmed = buffer.trim();
        buffer = '';
        if (trimmed.length >= 4) {
          e.preventDefault();
          onScanRef.current(trimmed);
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);
}
