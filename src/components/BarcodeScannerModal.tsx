import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import {
  Camera,
  Flashlight,
  ImageUp,
  Keyboard,
  RefreshCw,
  ScanBarcode,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { BarcodeSettings } from '../types';
import { feedbackOnScan, isMobileDevice } from '../lib/barcode';

interface BarcodeScannerModalProps {
  title?: string;
  subtitle?: string;
  settings: BarcodeSettings;
  continuous?: boolean;
  onScan: (code: string, formatName?: string) => void;
  onClose: () => void;
}

export function BarcodeScannerModal({
  title = 'Scan Barcode / QR Code',
  subtitle,
  settings,
  continuous = false,
  onScan,
  onClose,
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const mountedRef = useRef(true);

  const mobile = isMobileDevice();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceIndex, setActiveDeviceIndex] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [error, setError] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(settings.beepOnScan);
  const [manualCode, setManualCode] = useState('');
  const [recentScans, setRecentScans] = useState<Array<{ code: string; format: string; at: string }>>([]);
  const [continuousMode, setContinuousMode] = useState(continuous);

  const stopCamera = useCallback(() => {
    try {
      controlsRef.current?.stop();
    } catch {
      // ignore stop errors
    }
    controlsRef.current = null;
    const video = videoRef.current;
    if (video && video.srcObject) {
      const stream = video.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    }
    setScanning(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const handleDecoded = useCallback(
    (rawText: string, formatName?: string) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;
      const now = Date.now();
      if (lastScanRef.current.code === cleaned && now - lastScanRef.current.at < 1400) {
        return;
      }
      lastScanRef.current = { code: cleaned, at: now };

      feedbackOnScan({
        beepOnScan: soundEnabled,
        vibrateOnScan: settings.vibrateOnScan,
      });

      setRecentScans((prev) => [
        { code: cleaned, format: formatName || 'BARCODE', at: new Date().toLocaleTimeString() },
        ...prev.slice(0, 4),
      ]);

      onScan(cleaned, formatName);

      if (!continuousMode) {
        stopCamera();
        onClose();
      }
    },
    [continuousMode, onClose, onScan, settings.vibrateOnScan, soundEnabled, stopCamera],
  );

  const startCamera = useCallback(
    async (preferredDeviceId?: string) => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setPermissionDenied(false);
        setError(
          'Live camera is unavailable here. Tap "Scan from Photo" (opens phone camera), use a USB/Bluetooth scanner, or enter the code below.',
        );
        return;
      }
      const videoEl = videoRef.current;
      if (!videoEl) return;

      stopCamera();
      setStarting(true);
      setError('');
      setPermissionDenied(false);

      try {
        const reader = new BrowserMultiFormatReader(undefined, {
          delayBetweenScanAttempts: 120,
        });

        const constraints: MediaStreamConstraints = preferredDeviceId
          ? { video: { deviceId: { exact: preferredDeviceId } }, audio: false }
          : {
              video:
                mobile || settings.preferPhoneCamera
                  ? { facingMode: { ideal: 'environment' } }
                  : true,
              audio: false,
            };

        const controls = await reader.decodeFromConstraints(
          constraints,
          videoEl,
          (result, _err, _ctrl) => {
            if (result && mountedRef.current) {
              const formatLabel =
                typeof result.getBarcodeFormat === 'function'
                  ? String(result.getBarcodeFormat())
                  : undefined;
              handleDecoded(result.getText(), formatLabel);
            }
          },
        );

        if (!mountedRef.current) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setScanning(true);

        // Enumerate cameras now that permission is granted
        BrowserMultiFormatReader.listVideoInputDevices()
          .then((allDevices) => {
            if (!mountedRef.current) return;
            setDevices(allDevices);
            if (preferredDeviceId) {
              const idx = allDevices.findIndex((d) => d.deviceId === preferredDeviceId);
              if (idx >= 0) setActiveDeviceIndex(idx);
            } else {
              const backIdx = allDevices.findIndex((d) =>
                /back|rear|environment|wide/i.test(d.label || ''),
              );
              if (backIdx >= 0) setActiveDeviceIndex(backIdx);
            }
          })
          .catch(() => undefined);

        // Detect torch support on mobile cameras
        const stream = videoEl.srcObject as MediaStream | null;
        const track = stream?.getVideoTracks?.()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as { torch?: boolean };
          setTorchSupported(Boolean(caps?.torch));
        }
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        const msg = err instanceof Error ? err.message : '';
        if (
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          /permission denied/i.test(msg)
        ) {
          setPermissionDenied(true);
          setError(
            'Camera access is blocked or not yet allowed. Allow camera permission in your browser bar (or use "Scan from Photo" below to capture directly).',
          );
        } else if (name === 'NotFoundError' || /not found|requested device/i.test(msg)) {
          setError(
            'No camera was detected on this device. Use "Scan from Photo", a USB/Bluetooth scanner, or type the code below.',
          );
        } else {
          setError(
            'Could not start live camera preview. Use "Scan from Photo", try Retry Camera, or type the code below.',
          );
        }
      } finally {
        if (mountedRef.current) setStarting(false);
      }
    },
    [handleDecoded, mobile, settings.preferPhoneCamera, stopCamera],
  );

  useEffect(() => {
    mountedRef.current = true;
    const initCamera = async () => {
      // Avoid triggering a doomed getUserMedia prompt if browser already marked camera denied
      try {
        if (navigator.permissions && typeof navigator.permissions.query === 'function') {
          const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
          if (!mountedRef.current) return;
          if (status.state === 'denied') {
            setPermissionDenied(true);
            setError(
              'Camera access is currently blocked in this browser. Allow it in your browser site settings, or tap "Scan from Photo" below.',
            );
            return;
          }
        }
      } catch {
        // Permissions API unsupported for 'camera' (e.g. Safari) — proceed normally
      }
      if (mobile ? settings.autoStartCameraOnMobile !== false : true) {
        void startCamera();
      }
    };
    void initCamera();
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSwitchCamera = async () => {
    if (devices.length < 2) return;
    const nextIdx = (activeDeviceIndex + 1) % devices.length;
    setActiveDeviceIndex(nextIdx);
    await startCamera(devices[nextIdx]?.deviceId);
  };

  const handleToggleTorch = async () => {
    const stream = videoRef.current?.srcObject as MediaStream | null;
    const track = stream?.getVideoTracks?.()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // torch toggle unsupported on this track
    }
  };

  const handleScanFromImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const url = URL.createObjectURL(file);
    try {
      const reader = new BrowserMultiFormatReader();
      const result = await reader.decodeFromImageUrl(url);
      if (result) {
        const formatLabel =
          typeof result.getBarcodeFormat === 'function'
            ? String(result.getBarcodeFormat())
            : undefined;
        handleDecoded(result.getText(), formatLabel);
      }
    } catch {
      setError('No readable barcode or QR code found in that image. Try a clearer close-up photo.');
    } finally {
      URL.revokeObjectURL(url);
      e.target.value = '';
    }
  };

  const handleManualSubmit = () => {
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    handleDecoded(cleaned, 'MANUAL');
    setManualCode('');
  };

  const modalContent = (
    <div
      className="fixed inset-0 bg-slate-950/75 z-[70] flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {mobile ? (
                <Smartphone className="w-4 h-4 text-blue-600 shrink-0" />
              ) : (
                <ScanBarcode className="w-4 h-4 text-blue-600 shrink-0" />
              )}
              <h3 className="text-sm font-display font-semibold text-slate-900 truncate">
                {title}
              </h3>
            </div>
            <p className="text-[11px] text-slate-500 truncate">
              {subtitle ||
                (mobile
                  ? 'Phone camera detected — rear camera for EAN, UPC, Code 128 & QR'
                  : 'Supports webcam, photo upload, USB/Bluetooth scanner, or manual entry')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close scanner"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera Viewport */}
        <div className="relative bg-slate-950 aspect-[4/3] sm:aspect-video w-full overflow-hidden flex items-center justify-center shrink-0">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className="w-full h-full object-cover"
          />

          {/* Scan Reticle Overlay */}
          {scanning && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-[78%] max-w-[300px] h-[46%] max-h-[160px] rounded-xl border-2 border-blue-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.42)] relative">
                <div className="absolute left-3 right-3 top-1/2 -translate-y-1/2 h-0.5 bg-red-500/85 shadow-[0_0_8px_rgba(239,68,68,0.85)] animate-pulse" />
                <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-medium text-white bg-slate-950/70 px-2 py-0.5 rounded">
                  Align barcode or QR inside frame
                </span>
              </div>
            </div>
          )}

          {starting && (
            <div className="absolute inset-0 bg-slate-950/70 flex flex-col items-center justify-center text-white text-xs gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-blue-400" />
              <span>{mobile ? 'Opening phone rear camera...' : 'Starting camera...'}</span>
            </div>
          )}

          {!scanning && !starting && (
            <div className="absolute inset-0 bg-slate-900/92 flex flex-col items-center justify-center text-center p-4 gap-3 text-white">
              <Camera className="w-8 h-8 text-slate-400" />
              <div className="text-xs text-slate-200 max-w-sm leading-relaxed">
                {error || 'Tap below to activate your camera for barcode & QR scanning.'}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => startCamera()}
                  className="h-8 px-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>
                    {permissionDenied
                      ? 'Retry Camera'
                      : mobile
                        ? 'Use Phone Camera'
                        : 'Start Camera'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3.5 bg-white hover:bg-slate-100 text-slate-900 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ImageUp className="w-3.5 h-3.5" />
                  <span>Scan from Photo</span>
                </button>
              </div>
            </div>
          )}

          {/* Top Floating Controls */}
          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
            {torchSupported && (
              <button
                type="button"
                onClick={handleToggleTorch}
                title="Toggle flashlight"
                className={`h-8 w-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  torchOn
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-950/65 text-white hover:bg-slate-950/85'
                }`}
              >
                <Flashlight className="w-4 h-4" />
              </button>
            )}
            {devices.length > 1 && (
              <button
                type="button"
                onClick={handleSwitchCamera}
                title="Switch camera"
                className="h-8 px-2.5 rounded-full bg-slate-950/65 hover:bg-slate-950/85 text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Flip</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              title={soundEnabled ? 'Mute scan beep' : 'Enable scan beep'}
              className="h-8 w-8 rounded-full bg-slate-950/65 hover:bg-slate-950/85 text-white flex items-center justify-center cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Bottom Controls (no nested <form> tag — safe inside any parent form) */}
        <div className="p-3 space-y-2.5 overflow-y-auto text-xs">
          {error && scanning && (
            <div className="px-2.5 py-1.5 rounded bg-red-50 border border-red-200 text-red-700 text-[11px]">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={continuousMode}
                onChange={(e) => setContinuousMode(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Continuous multi-scan mode</span>
            </label>

            <div className="flex items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleScanFromImage}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-7 px-2.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <ImageUp className="w-3.5 h-3.5" />
                <span>Scan from Photo</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Keyboard className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleManualSubmit();
                  }
                }}
                placeholder="Or type / scan with USB reader..."
                className="w-full h-8 pl-8 pr-2.5 border border-slate-200 rounded-md font-mono text-xs focus:outline-none focus:border-blue-600"
              />
            </div>
            <button
              type="button"
              onClick={handleManualSubmit}
              className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-medium cursor-pointer"
            >
              Use Code
            </button>
          </div>

          {recentScans.length > 0 && (
            <div className="pt-1 border-t border-slate-100">
              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400 mb-1">
                Scanned this session
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {recentScans.map((entry, idx) => (
                  <div
                    key={`${entry.code}-${idx}`}
                    className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800"
                  >
                    <span className="font-mono font-medium truncate">{entry.code}</span>
                    <span className="text-[10px] text-emerald-600 shrink-0 ml-2">
                      {entry.format} · {entry.at}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
