import React, { useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  Check,
  MapPin,
  Monitor,
  MonitorPlay,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  QrCode,
  Search,
  Smartphone,
  Tablet,
  Trash2,
  X,
} from 'lucide-react';
import { ScreenOrientation, ScreenStatus, TabletopDevice } from '../types';
import { generatePairingCode } from '../utils/devices';

export interface PairPhysicalScreenInput {
  pin: string;
  name: string;
  locationZone: string;
  orientation: ScreenOrientation;
}

interface DevicesManagerProps {
  venueName: string;
  monthlyBaseFeePerUnit: number;
  devices: TabletopDevice[];
  onChange: (nextDevices: TabletopDevice[]) => void;
  onPreviewDevice?: (orientation: ScreenOrientation) => void;
  onPairDeviceWithPin?: (input: PairPhysicalScreenInput) => Promise<void>;
  onUnpairDevice?: (device: TabletopDevice) => Promise<void>;
  initialPairPin?: string | null;
  onConsumeInitialPairPin?: () => void;
}

type StatusFilter = 'all' | 'active' | 'paused';
type AddMode = 'pair' | 'reserve';

const ZONE_PRESETS = ['Main Dining', 'Bar Counter', 'Patio', 'Booths', 'Private Room'];

function extractSixDigitPin(rawPayload: string): string | null {
  const trimmed = rawPayload.trim();
  if (!trimmed) return null;

  if (/^\d{6}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsedUrl = new URL(trimmed);
    const paramPin =
      parsedUrl.searchParams.get('pairPin') || parsedUrl.searchParams.get('pin') || '';
    const digits = paramPin.replace(/\D/g, '');
    if (/^\d{6}$/.test(digits)) {
      return digits;
    }
  } catch {
    // Not a URL, check query-style or JSON or raw text below
  }

  try {
    const parsedJson = JSON.parse(trimmed) as { pairPin?: unknown; pin?: unknown };
    const candidate = String(parsedJson.pairPin ?? parsedJson.pin ?? '').replace(/\D/g, '');
    if (/^\d{6}$/.test(candidate)) {
      return candidate;
    }
  } catch {
    // Not JSON
  }

  const queryMatch = trimmed.match(/(?:pairPin|pin)=(\d{6})/i);
  if (queryMatch?.[1]) {
    return queryMatch[1];
  }

  const looseMatch = trimmed.match(/\b(\d{6})\b/);
  return looseMatch?.[1] ?? null;
}

export const DevicesManager: React.FC<DevicesManagerProps> = ({
  venueName,
  monthlyBaseFeePerUnit,
  devices,
  onChange,
  onPreviewDevice,
  onPairDeviceWithPin,
  onUnpairDevice,
  initialPairPin,
  onConsumeInitialPairPin,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>('pair');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Physical QR/PIN pairing form state
  const [pairPin, setPairPin] = useState('');
  const [pairName, setPairName] = useState('');
  const [pairZone, setPairZone] = useState('Main Dining');
  const [pairOrientation, setPairOrientation] = useState<ScreenOrientation>('portrait-9-16');
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const [pairNotice, setPairNotice] = useState<string | null>(null);

  // Camera QR Scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Virtual slot reserve form state
  const [newName, setNewName] = useState('');
  const [newZone, setNewZone] = useState('Main Dining');
  const [newOrientation, setNewOrientation] = useState<ScreenOrientation>('portrait-9-16');
  const [newQuantity, setNewQuantity] = useState(1);
  const [newStatus, setNewStatus] = useState<ScreenStatus>('active');

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editZone, setEditZone] = useState('');
  const [editOrientation, setEditOrientation] =
    useState<ScreenOrientation>('portrait-9-16');

  // Inline delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [unpairingId, setUnpairingId] = useState<string | null>(null);

  // Auto-open pairing form when navigating in via scanned QR URL (?pairPin=123456)
  useEffect(() => {
    const clean = (initialPairPin ?? '').replace(/\D/g, '').slice(0, 6);
    if (clean.length === 6) {
      setAddMode('pair');
      setPairPin(clean);
      setPairName(`Table ${devices.length + 1}`);
      setPairZone('Main Dining');
      setPairOrientation('portrait-9-16');
      setPairError(null);
      setShowAddForm(true);
      onConsumeInitialPairPin?.();
    }
  }, [initialPairPin, devices.length, onConsumeInitialPairPin]);

  // Camera QR scanner lifecycle
  useEffect(() => {
    if (!scannerOpen) return;

    let active = true;
    let stream: MediaStream | null = null;
    let frameTimerId: number | null = null;

    const stopStream = () => {
      if (frameTimerId !== null) {
        window.clearTimeout(frameTimerId);
        frameTimerId = null;
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    const startScanner = async () => {
      setScannerError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setScannerError(
          'Camera access is not supported in this browser. Enter the 6-digit PIN from the tabletop screen manually.'
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (!active) {
          stopStream();
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => null);

        type NativeBarcodeDetector = {
          detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
        };
        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => NativeBarcodeDetector;
          }
        ).BarcodeDetector;
        const nativeDetector = BarcodeDetectorCtor
          ? new BarcodeDetectorCtor({ formats: ['qr_code'] })
          : null;

        const scanLoop = async () => {
          if (!active) return;
          const el = videoRef.current;
          if (!el || el.readyState < 2 || el.videoWidth === 0 || el.videoHeight === 0) {
            frameTimerId = window.setTimeout(scanLoop, 140);
            return;
          }

          let decodedRaw: string | null = null;
          if (nativeDetector) {
            try {
              const results = await nativeDetector.detect(el);
              if (results[0]?.rawValue) {
                decodedRaw = results[0].rawValue;
              }
            } catch {
              // Fall back to jsQR below
            }
          }

          if (!decodedRaw) {
            const canvas = scanCanvasRef.current ?? document.createElement('canvas');
            scanCanvasRef.current = canvas;
            const maxDim = 640;
            const scale = Math.min(1, maxDim / Math.max(el.videoWidth, el.videoHeight));
            canvas.width = Math.max(1, Math.round(el.videoWidth * scale));
            canvas.height = Math.max(1, Math.round(el.videoHeight * scale));
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (code?.data) {
                decodedRaw = code.data;
              }
            }
          }

          if (decodedRaw) {
            const extractedPin = extractSixDigitPin(decodedRaw);
            if (extractedPin) {
              setPairPin(extractedPin);
              setPairError(null);
              setScannerOpen(false);
              stopStream();
              return;
            }
          }

          if (active) {
            frameTimerId = window.setTimeout(scanLoop, 130);
          }
        };

        frameTimerId = window.setTimeout(scanLoop, 180);
      } catch {
        if (active) {
          setScannerError(
            'Camera permission was denied or unavailable. Type the 6-digit PIN from the tabletop screen below.'
          );
        }
      }
    };

    void startScanner();

    return () => {
      active = false;
      stopStream();
    };
  }, [scannerOpen]);

  const activeCount = useMemo(
    () => devices.filter((d) => d.status === 'active').length,
    [devices]
  );
  const pairedCount = useMemo(
    () => devices.filter((d) => Boolean(d.kioskToken)).length,
    [devices]
  );
  const pausedCount = devices.length - activeCount;
  const monthlyHardwareTotal = activeCount * monthlyBaseFeePerUnit;

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((d) => {
      if (statusFilter === 'active' && d.status !== 'active') return false;
      if (statusFilter === 'paused' && d.status !== 'paused') return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.locationZone.toLowerCase().includes(q) ||
        d.pairingCode.toLowerCase().includes(q)
      );
    });
  }, [devices, searchQuery, statusFilter]);

  const openAddForm = (mode: AddMode = 'pair') => {
    const nextNumber = devices.length + 1;
    setAddMode(mode);
    setPairPin('');
    setPairName(`Table ${nextNumber}`);
    setPairZone('Main Dining');
    setPairOrientation('portrait-9-16');
    setPairError(null);
    setPairNotice(null);

    setNewName(`Table ${nextNumber}`);
    setNewZone('Main Dining');
    setNewOrientation('portrait-9-16');
    setNewQuantity(1);
    setNewStatus('active');
    setShowAddForm(true);
  };

  const handlePairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onPairDeviceWithPin) return;

    const cleanPin = pairPin.replace(/\D/g, '');
    if (!/^\d{6}$/.test(cleanPin)) {
      setPairError('Enter the 6-digit PIN shown on the tabletop screen or scan its QR code.');
      return;
    }

    setPairError(null);
    setPairNotice(null);
    setPairingBusy(true);
    try {
      const assignedName = pairName.trim() || `Table ${devices.length + 1}`;
      await onPairDeviceWithPin({
        pin: cleanPin,
        name: assignedName,
        locationZone: pairZone.trim() || 'Main Dining',
        orientation: pairOrientation,
      });
      setScannerOpen(false);
      setShowAddForm(false);
      setPairPin('');
      setPairNotice(
        `${assignedName} paired and pushed live to its tabletop display.`
      );
    } catch (err) {
      setPairError(
        err instanceof Error
          ? err.message
          : 'Could not pair tabletop device. Verify the 6-digit code.'
      );
    } finally {
      setPairingBusy(false);
    }
  };

  const handleAddDevices = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.max(1, Math.min(25, Math.round(Number(newQuantity) || 1)));
    const baseName = newName.trim() || `Screen ${devices.length + 1}`;
    const zone = newZone.trim() || 'Main Dining';

    const created: TabletopDevice[] = Array.from({ length: qty }, (_, idx) => {
      const label = qty === 1 ? baseName : `${baseName} ${idx + 1}`;
      return {
        id: `dev_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        name: label,
        locationZone: zone,
        orientation: newOrientation,
        pairingCode: generatePairingCode(),
        status: newStatus,
      };
    });

    onChange([...created, ...devices]);
    setShowAddForm(false);
  };

  const startEdit = (device: TabletopDevice) => {
    setConfirmDeleteId(null);
    setEditingId(device.id);
    setEditName(device.name);
    setEditZone(device.locationZone);
    setEditOrientation(device.orientation);
  };

  const saveEdit = (deviceId: string) => {
    onChange(
      devices.map((d) =>
        d.id === deviceId
          ? {
              ...d,
              name: editName.trim() || d.name,
              locationZone: editZone.trim() || 'Main Dining',
              orientation: editOrientation,
            }
          : d
      )
    );
    setEditingId(null);
  };

  const toggleStatus = (deviceId: string) => {
    onChange(
      devices.map((d) =>
        d.id === deviceId
          ? { ...d, status: d.status === 'active' ? 'paused' : 'active' }
          : d
      )
    );
  };

  const deleteDevice = async (device: TabletopDevice) => {
    setUnpairingId(device.id);
    try {
      if (onUnpairDevice) {
        await onUnpairDevice(device);
      } else {
        onChange(devices.filter((d) => d.id !== device.id));
      }
      setConfirmDeleteId(null);
      if (editingId === device.id) {
        setEditingId(null);
      }
    } finally {
      setUnpairingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-[24px] border border-white/90 bg-white px-5 py-4.5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-display font-semibold tracking-tight text-slate-900">
            Assigned Screens &amp; Devices
          </h2>
          <p className="text-xs text-slate-500 mt-1 tabular-nums flex flex-wrap items-center gap-x-1.5">
            <span>{venueName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-emerald-700">{activeCount} active</span>
            {pairedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#008b96]">{pairedCount} paired live</span>
              </>
            )}
            {pausedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{pausedCount} paused</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>${monthlyHardwareTotal.toFixed(2)}/mo base</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (showAddForm) {
              setScannerOpen(false);
              setShowAddForm(false);
            } else {
              openAddForm('pair');
            }
          }}
          className={`min-h-[44px] inline-flex items-center gap-2 rounded-2xl px-4.5 py-2.5 text-[13px] font-semibold transition-all whitespace-nowrap shrink-0 ${
            showAddForm
              ? 'border border-slate-200/90 bg-white text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.06)] hover:bg-slate-50'
              : 'bg-[#00a8b5] hover:bg-[#0095a1] text-white shadow-[0_6px_16px_rgba(0,168,181,0.3)]'
          }`}
        >
          {showAddForm ? (
            <>
              <X className="w-4 h-4" aria-hidden="true" />
              Close Form
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Device
            </>
          )}
        </button>
      </div>

      {pairNotice && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-800 shadow-xs flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
            {pairNotice}
          </span>
          <button
            type="button"
            onClick={() => setPairNotice(null)}
            className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-100 shrink-0"
            aria-label="Dismiss pairing confirmation"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Add Device / Pair Physical Screen Form */}
      {showAddForm && (
        <div className="rounded-[26px] border border-white/90 bg-[#f8fafc] shadow-[0_14px_38px_rgba(15,23,42,0.08)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-100/90 border border-slate-200/60">
              <button
                type="button"
                onClick={() => {
                  setAddMode('pair');
                  setPairError(null);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                  addMode === 'pair'
                    ? 'bg-white text-[#008b96] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pair Tabletop Screen (PIN / QR)
              </button>
              <button
                type="button"
                onClick={() => {
                  setScannerOpen(false);
                  setAddMode('reserve');
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                  addMode === 'reserve'
                    ? 'bg-white text-[#008b96] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Reserve Slots
              </button>
            </div>
            <span className="text-xs text-slate-500">
              Syncs active unit count &amp; live content automatically
            </span>
          </div>

          {addMode === 'pair' ? (
            <form onSubmit={handlePairSubmit} className="p-5 space-y-4">
              {pairError && (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
                  {pairError}
                </div>
              )}

              {/* 6-Digit PIN + Inline QR Scanner Trigger */}
              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <label
                      htmlFor="pair-pin-input"
                      className="block text-[13px] font-semibold text-slate-900"
                    >
                      Tabletop Pairing Code
                    </label>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Scan the QR code on the tabletop screen or enter its 6-digit PIN.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setScannerError(null);
                      setScannerOpen((prev) => !prev);
                    }}
                    className={`min-h-[40px] inline-flex items-center gap-2 rounded-2xl px-4 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                      scannerOpen
                        ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs'
                        : 'bg-[#00a8b5] hover:bg-[#0095a1] text-white shadow-[0_4px_12px_rgba(0,168,181,0.28)]'
                    }`}
                  >
                    {scannerOpen ? (
                      <>
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        Close Camera
                      </>
                    ) : (
                      <>
                        <QrCode className="w-4 h-4" aria-hidden="true" />
                        Scan QR Code
                      </>
                    )}
                  </button>
                </div>

                {scannerOpen && (
                  <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-950 relative">
                    <div className="aspect-video max-h-64 w-full relative flex items-center justify-center">
                      <video
                        ref={videoRef}
                        muted
                        playsInline
                        autoPlay
                        className="w-full h-full object-cover"
                      />
                      {/* Scanning Reticle */}
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <div className="w-40 h-40 rounded-2xl border-2 border-[#00d4e4] shadow-[0_0_0_9999px_rgba(15,23,42,0.48)]" />
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5 bg-slate-900 text-xs text-slate-200 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2">
                        <Camera className="w-4 h-4 text-[#00d4e4]" aria-hidden="true" />
                        Point your camera at the QR code on the tabletop display
                      </span>
                    </div>
                    {scannerError && (
                      <div className="px-3.5 py-2.5 bg-red-950/90 text-xs text-red-200 border-t border-red-800">
                        {scannerError}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <input
                    id="pair-pin-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={pairPin}
                    onChange={(e) => {
                      setPairPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (pairError) setPairError(null);
                    }}
                    placeholder="000000"
                    className="w-full rounded-2xl border border-slate-200/90 bg-[#f8fafc] px-4 py-3 text-2xl font-mono font-bold tracking-[0.35em] text-center text-slate-900 tabular-nums focus:border-[#00a8b5] focus:bg-white focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none transition-all"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                    Table / Screen Name
                  </label>
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                    <Monitor className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
                    <input
                      type="text"
                      required
                      value={pairName}
                      onChange={(e) => setPairName(e.target.value)}
                      placeholder="e.g. Table 4 or Patio Bar"
                      className="w-full bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                    Screen Orientation
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'portrait-9-16', label: 'Portrait 9:16', icon: Smartphone },
                        { id: 'landscape-10', label: 'Landscape 10"', icon: Tablet },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const isSelected = pairOrientation === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPairOrientation(opt.id)}
                          aria-pressed={isSelected}
                          className={`min-h-[44px] flex items-center justify-center gap-2 rounded-2xl px-3 py-2 text-xs font-medium transition-all ${
                            isSelected
                              ? 'border-[1.5px] border-[#00a8b5] bg-[#ecfeff] text-slate-900 shadow-[0_2px_8px_rgba(0,168,181,0.14)]'
                              : 'border border-slate-200/80 bg-white text-slate-700 shadow-[0_2px_8px_rgba(15,23,42,0.04)] hover:border-slate-300'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isSelected ? 'text-[#008b96]' : 'text-slate-500'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                  Location / Zone
                </label>
                <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                  <MapPin className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
                  <input
                    type="text"
                    value={pairZone}
                    onChange={(e) => setPairZone(e.target.value)}
                    placeholder="e.g. Main Dining, Bar Counter"
                    className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {ZONE_PRESETS.map((preset) => {
                    const isSelected = pairZone === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPairZone(preset)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
                          isSelected
                            ? 'border border-[#00a8b5] bg-[#ecfeff] text-[#008b96]'
                            : 'border border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={() => {
                    setScannerOpen(false);
                    setShowAddForm(false);
                  }}
                  className="min-h-[44px] rounded-2xl border border-slate-200/90 bg-white px-5 py-2.5 text-[13px] font-semibold text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.06)] hover:bg-slate-50 whitespace-nowrap transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pairingBusy || pairPin.length !== 6}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.3)] whitespace-nowrap disabled:opacity-50 transition-all"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  {pairingBusy ? 'Linking Tabletop...' : 'Link Tabletop Device'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleAddDevices} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                    Screen Name / Table Label
                  </label>
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                    <Monitor className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
                    <input
                      type="text"
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Table 19 or Patio Bar"
                      className="w-full bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                    Location / Zone
                  </label>
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                    <MapPin className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
                    <input
                      type="text"
                      value={newZone}
                      onChange={(e) => setNewZone(e.target.value)}
                      placeholder="e.g. Main Dining, Bar Counter"
                      className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {ZONE_PRESETS.map((preset) => {
                  const isSelected = newZone === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNewZone(preset)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
                        isSelected
                          ? 'border border-[#00a8b5] bg-[#ecfeff] text-[#008b96]'
                          : 'border border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                    Screen Orientation
                  </label>
                  <select
                    value={newOrientation}
                    onChange={(e) => setNewOrientation(e.target.value as ScreenOrientation)}
                    className="w-full rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
                  >
                    <option value="portrait-9-16">Portrait 9:16 (Tabletop)</option>
                    <option value="landscape-10">Landscape 10&quot; (Bar / Counter)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                    Screens to Add
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={newQuantity}
                    onChange={(e) => setNewQuantity(Number(e.target.value))}
                    className="w-full rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
                    Initial Status
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as ScreenStatus)}
                    className="w-full rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
                  >
                    <option value="active">Active (Live &amp; Billed)</option>
                    <option value="paused">Paused (Standby)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="min-h-[44px] rounded-2xl border border-slate-200/90 bg-white px-5 py-2.5 text-[13px] font-semibold text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.06)] hover:bg-slate-50 whitespace-nowrap transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.3)] whitespace-nowrap transition-all"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  {newQuantity > 1 ? `Add ${newQuantity} Slots` : 'Add Slot'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
          <Search className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search screen name, zone, or pairing code..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.04)] self-start sm:self-auto">
          {(
            [
              { id: 'all', label: `All (${devices.length})` },
              { id: 'active', label: `Active (${activeCount})` },
              { id: 'paused', label: `Paused (${pausedCount})` },
            ] as { id: StatusFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                statusFilter === tab.id
                  ? 'bg-[#00a8b5] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Assigned Devices List */}
      {filteredDevices.length === 0 ? (
        <div className="rounded-[24px] border border-white/90 bg-white px-6 py-12 text-center shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
          <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center mx-auto mb-3">
            <Monitor className="w-6 h-6 text-[#008b96]" aria-hidden="true" />
          </div>
          <p className="text-base font-display font-semibold text-slate-900">
            {devices.length === 0
              ? 'No screens assigned to this account yet'
              : 'No screens match your search or filter'}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 max-w-sm mx-auto leading-relaxed">
            {devices.length === 0
              ? 'Click Add Device and scan the QR code or enter the 6-digit PIN from your tabletop display.'
              : 'Try clearing your search or switching the status filter.'}
          </p>
          {devices.length === 0 && (
            <button
              type="button"
              onClick={() => openAddForm('pair')}
              className="mt-5 min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.3)] whitespace-nowrap transition-all"
            >
              <QrCode className="w-4 h-4" aria-hidden="true" />
              Pair First Tabletop Screen
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredDevices.map((device) => {
            const isEditing = editingId === device.id;
            const isConfirmingDelete = confirmDeleteId === device.id;
            const isActive = device.status === 'active';
            const isPairedHardware = Boolean(device.kioskToken);

            return (
              <div
                key={device.id}
                className={`rounded-2xl border p-4 transition-all ${
                  isActive
                    ? 'border-slate-200/80 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] hover:border-slate-300/90'
                    : 'border-slate-200/70 bg-slate-50/90'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Screen Name
                        </label>
                        <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white transition-all">
                          <Monitor className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full bg-transparent text-sm font-medium text-slate-900 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Location / Zone
                        </label>
                        <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white transition-all">
                          <MapPin className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                          <input
                            type="text"
                            value={editZone}
                            onChange={(e) => setEditZone(e.target.value)}
                            className="w-full bg-transparent text-sm text-slate-900 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Orientation
                        </label>
                        <select
                          value={editOrientation}
                          onChange={(e) =>
                            setEditOrientation(e.target.value as ScreenOrientation)
                          }
                          className="w-full rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 text-sm text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                        >
                          <option value="portrait-9-16">Portrait 9:16</option>
                          <option value="landscape-10">Landscape 10&quot;</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-2 text-xs font-semibold text-[#008b96] shadow-xs hover:bg-slate-50 whitespace-nowrap"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => saveEdit(device.id)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(0,168,181,0.28)] whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Save Screen
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'border-[#00a8b5]/25 bg-[#ecfeff] text-[#008b96]'
                              : 'border-slate-200 bg-slate-100 text-slate-400'
                          }`}
                        >
                          {device.orientation === 'landscape-10' ? (
                            <Tablet className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            <Smartphone className="w-5 h-5" aria-hidden="true" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[15px] font-display font-semibold text-slate-900 truncate">
                              {device.name}
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                isActive ? 'text-emerald-700' : 'text-slate-400'
                              }`}
                            >
                              {isActive ? 'Active' : 'Paused'}
                            </span>
                            {isPairedHardware && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-xs font-semibold text-[#008b96]">
                                  Paired Hardware
                                </span>
                              </>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-x-1.5">
                            <span>{device.locationZone || 'Main Dining'}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {device.orientation === 'landscape-10'
                                ? 'Landscape 10"'
                                : 'Portrait 9:16'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-medium text-slate-700">
                              {device.pairingCode}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                        {onPreviewDevice && (
                          <button
                            type="button"
                            onClick={() => onPreviewDevice(device.orientation)}
                            title="Preview in emulator"
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#008b96] hover:bg-[#ecfeff] transition-colors whitespace-nowrap shrink-0"
                          >
                            <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
                            Preview
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleStatus(device.id)}
                          title={isActive ? 'Pause screen remotely' : 'Activate screen remotely'}
                          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          {isActive ? (
                            <>
                              <PauseCircle className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                              Pause
                            </>
                          ) : (
                            <>
                              <PlayCircle className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                              Activate
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(device)}
                          title="Edit screen details"
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#008b96] hover:bg-[#ecfeff] transition-colors"
                          aria-label={`Edit ${device.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteId(isConfirmingDelete ? null : device.id)
                          }
                          title={
                            isPairedHardware
                              ? 'Unpair and remove screen'
                              : 'Delete screen from account'
                          }
                          className="min-h-[38px] inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {isPairedHardware ? 'Unpair' : 'Delete'}
                        </button>
                      </div>
                    </div>

                    {isConfirmingDelete && (
                      <div className="rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="text-xs text-red-800 leading-relaxed">
                          {isPairedHardware
                            ? `Unpair ${device.name} (${device.pairingCode})? The physical tabletop screen will return immediately to QR pairing setup.`
                            : `Remove ${device.name} (${device.pairingCode}) from ${venueName}?`}
                        </p>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[38px] flex-1 sm:flex-none rounded-xl border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={unpairingId === device.id}
                            onClick={() => void deleteDevice(device)}
                            className="min-h-[38px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap disabled:opacity-60"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            {unpairingId === device.id
                              ? 'Unpairing...'
                              : isPairedHardware
                                ? 'Confirm Unpair'
                                : 'Confirm Delete'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
