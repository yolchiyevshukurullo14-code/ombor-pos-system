import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, Flashlight, RefreshCw, Repeat, X } from 'lucide-react';
import { playScanBeep, vibrateScan } from '../hooks/useBarcodeListener';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  allowContinuous?: boolean;
  initialContinuous?: boolean;
  title?: string;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.QR_CODE,
];

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onDetected,
  allowContinuous = false,
  initialContinuous = false,
  title = 'Shtrix-kod skaneri',
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [continuous, setContinuous] = useState(initialContinuous);
  const continuousRef = useRef(continuous);
  continuousRef.current = continuous;

  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [cameraIndex, setCameraIndex] = useState(0);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastScannedCode, setLastScannedCode] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    if (isOpen) {
      setContinuous(initialContinuous);
      setLastScannedCode(null);
      setErrorMsg(null);
      setTorchOn(false);
    }
  }, [isOpen, initialContinuous]);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const regionId = 'savdoflow-qr-reader';

    const stopScanner = async () => {
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (!instance) return;
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // Ignore cleanup errors
      }
    };

    const startScanner = async () => {
      setErrorMsg(null);
      setTorchOn(false);
      setTorchSupported(false);

      try {
        const availableCameras = await Html5Qrcode.getCameras();
        if (cancelled) return;
        setCameras(availableCameras);

        const qr = new Html5Qrcode(regionId, {
          formatsToSupport: SUPPORTED_FORMATS,
          verbose: false,
        });
        scannerRef.current = qr;

        let cameraConfig: string | MediaTrackConstraints = { facingMode: 'environment' };
        if (availableCameras.length > 0) {
          // Prefer rear camera on first open if cameraIndex === 0
          if (cameraIndex === 0) {
            const rear = availableCameras.find((c) =>
              /back|rear|environment|orqa/i.test(c.label)
            );
            cameraConfig = rear ? rear.id : availableCameras[availableCameras.length - 1].id;
          } else {
            cameraConfig = availableCameras[cameraIndex % availableCameras.length].id;
          }
        }

        await qr.start(
          cameraConfig,
          {
            fps: 12,
            qrbox: { width: 260, height: 150 },
            aspectRatio: 1.333,
          },
          (decodedText) => {
            const code = decodedText.trim();
            if (!code) return;
            const now = Date.now();
            if (
              lastScanRef.current.code === code &&
              now - lastScanRef.current.time < 1500
            ) {
              return;
            }
            lastScanRef.current = { code, time: now };
            setLastScannedCode(code);
            playScanBeep();
            vibrateScan();
            onDetectedRef.current(code);

            if (!continuousRef.current) {
              void stopScanner().then(() => onCloseRef.current());
            }
          },
          () => {
            // Ignore frame-by-frame decode misses
          }
        );

        if (cancelled) {
          await stopScanner();
          return;
        }

        // Check torch capability
        try {
          const capabilities = qr.getRunningTrackCapabilities() as MediaTrackCapabilities & {
            torch?: boolean;
          };
          setTorchSupported(Boolean(capabilities?.torch));
        } catch {
          setTorchSupported(false);
        }
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error
              ? err.message
              : "Kameraga ruxsat berilmadi yoki kamera topilmadi";
          setErrorMsg(
            `Kamerani ishga tushirib bo'lmadi: ${message}. Pastdan kodni qo'lda kiritishingiz mumkin.`
          );
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      void stopScanner();
    };
  }, [isOpen, cameraIndex]);

  const handleToggleTorch = async () => {
    const qr = scannerRef.current;
    if (!qr || !torchSupported) return;
    try {
      const next = !torchOn;
      await qr.applyVideoConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleFlipCamera = () => {
    if (cameras.length <= 1) return;
    setCameraIndex((prev) => (prev + 1) % cameras.length);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!trimmed) return;
    playScanBeep();
    onDetected(trimmed);
    setManualCode('');
    if (!continuous) {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden border border-slate-200">
        <div className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-emerald-400" />
            <h3 className="font-semibold text-base">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800"
            aria-label="Yopish"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {allowContinuous && (
            <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 cursor-pointer">
              <div className="flex items-center gap-2">
                <Repeat className={`w-4 h-4 ${continuous ? 'text-emerald-600' : 'text-slate-400'}`} />
                <div>
                  <div className="text-sm font-semibold text-slate-800">Uzluksiz skanerlash</div>
                  <div className="text-xs text-slate-500">
                    Har bir shtrix-kod avtomatik savatga qo'shiladi
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={continuous}
                onChange={(e) => setContinuous(e.target.checked)}
                className="h-5 w-5 rounded accent-emerald-600"
              />
            </label>
          )}

          <div className="relative rounded-xl overflow-hidden bg-slate-950 min-h-[240px] flex items-center justify-center">
            <div id="savdoflow-qr-reader" className="w-full" />
            {errorMsg && (
              <div className="p-4 text-center text-sm text-amber-200">{errorMsg}</div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleFlipCamera}
              disabled={cameras.length <= 1}
              className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <RefreshCw className="w-4 h-4" />
              Kamerani almashtirish
            </button>
            <button
              type="button"
              onClick={handleToggleTorch}
              disabled={!torchSupported}
              className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition ${
                torchOn
                  ? 'border-amber-500 bg-amber-50 text-amber-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              } disabled:opacity-40`}
            >
              <Flashlight className="w-4 h-4" />
              {torchOn ? "Chiroqni o'chirish" : 'Chiroq (Fonar)'}
            </button>
          </div>

          {lastScannedCode && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800">
              Oxirgi skanerlangan kod: <span className="font-mono font-bold">{lastScannedCode}</span>
            </div>
          )}

          <form onSubmit={handleManualSubmit} className="flex gap-2 pt-1">
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Shtrix-kodni qo'lda kiriting..."
              className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-base focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              OK
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
