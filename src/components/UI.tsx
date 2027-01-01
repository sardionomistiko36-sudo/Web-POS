import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  MessageCircle,
  Upload,
  X,
  CheckCircle2,
  AlertCircle,
  Printer,
  Camera,
  RefreshCw,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { buildWaUrl, captureVideoFrame, compressImageFile, formatRp, safeId } from '../lib/utils.ts';
import { createRecord, writeAuditLog } from '../lib/db.ts';
import type { UserProfile } from '../types.ts';

export interface ProofAiResult {
  qualityOk: boolean;
  category: string;
  detectedAmount: number;
  summary: string;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 mb-6 border-b border-slate-200 dark:border-slate-800">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex items-center flex-wrap gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  wide = false,
  printable = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  printable?: boolean;
}) {
  if (!open) return null;
  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4 ${
        printable ? 'print:static print:bg-white print:p-0 print:backdrop-blur-none' : 'no-print'
      }`}
    >
      <div
        className={`w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden ${
          printable ? 'print:border-0 print:max-h-none print:overflow-visible print:bg-white' : ''
        }`}
      >
        <div
          className={`flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0 ${
            printable ? 'no-print' : ''
          }`}
        >
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className={`p-6 overflow-y-auto ${printable ? 'print:p-0 print:overflow-visible' : ''}`}>{children}</div>
      </div>
    </div>
  );
}

export function Field({
  label,
  required,
  children,
  hint,
}: {
  label: string;
  required?: boolean;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
        {label}
        {required && <span className="text-rose-600 ml-0.5">*</span>}
      </span>
      {children}
      {hint && <span className="block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 transition-colors';

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer';

export const btnSecondary =
  'inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer';

export const btnDanger =
  'inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer';

export function StatusText({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}) {
  const color =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'danger'
          ? 'text-rose-700 dark:text-rose-400'
          : tone === 'info'
            ? 'text-blue-700 dark:text-blue-400'
            : 'text-slate-600 dark:text-slate-400';
  return <span className={`text-xs font-medium whitespace-nowrap ${color}`}>{label}</span>;
}

export function statusTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  const s = status.toLowerCase();
  if (
    s.includes('selesai') ||
    s.includes('paid') ||
    s.includes('approved') ||
    s.includes('present') ||
    s.includes('delivered') ||
    s.includes('aktif') ||
    s.includes('diserahkan') ||
    s.includes('ready') ||
    s.includes('siap')
  )
    return 'success';
  if (
    s.includes('batal') ||
    s.includes('void') ||
    s.includes('reject') ||
    s.includes('cancel') ||
    s.includes('nonaktif') ||
    s.includes('unpaid')
  )
    return 'danger';
  if (
    s.includes('menunggu') ||
    s.includes('pending') ||
    s.includes('partial') ||
    s.includes('late') ||
    s.includes('terlambat') ||
    s.includes('booked')
  )
    return 'warning';
  if (
    s.includes('proses') ||
    s.includes('diperiksa') ||
    s.includes('editing') ||
    s.includes('shooting') ||
    s.includes('confirmed') ||
    s.includes('pengujian')
  )
    return 'info';
  return 'neutral';
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
        {description}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function ToastBanner({
  toast,
  onClear,
}: {
  toast: { type: 'success' | 'error'; text: string } | null;
  onClear: () => void;
}) {
  if (!toast) return null;
  const isOk = toast.type === 'success';
  return (
    <div className="fixed bottom-5 right-5 z-[60] max-w-sm no-print">
      <div
        className={`flex items-start gap-2.5 px-4 py-3 rounded-lg border text-sm ${
          isOk
            ? 'bg-emerald-50 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
            : 'bg-rose-50 dark:bg-rose-950/90 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100'
        }`}
      >
        {isOk ? (
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
        ) : (
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
        )}
        <span className="flex-1 text-xs leading-relaxed">{toast.text}</span>
        <button onClick={onClear} className="text-current opacity-60 hover:opacity-100">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ImageUploadField({
  label,
  value,
  onChange,
  hint = 'Pilih file atau foto live dengan Kamera AI (otomatis dikompresi).',
  aiContext,
  onAiResult,
}: {
  label: string;
  value: string;
  onChange: (dataUrl: string) => void;
  hint?: string;
  aiContext?: string;
  onAiResult?: (res: ProofAiResult) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [camOpen, setCamOpen] = useState(false);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [streamReady, setStreamReady] = useState(false);
  const [camError, setCamError] = useState('');
  const [captured, setCaptured] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiResult, setAiResult] = useState<ProofAiResult | null>(null);
  const [savedAiSummary, setSavedAiSummary] = useState<ProofAiResult | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamReady(false);
  }, []);

  const startStream = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setCamError('');
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCamError('Peramban tidak mendukung akses kamera.');
          return;
        }
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setStreamReady(true);
      } catch {
        setCamError('Izin kamera ditolak atau kamera tidak tersedia di perangkat ini.');
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (camOpen && !captured) {
      void startStream(facing);
    } else if (!camOpen) {
      stopStream();
    }
    return () => {
      stopStream();
    };
  }, [camOpen, facing, captured, startStream, stopStream]);

  const handleCloseCam = () => {
    stopStream();
    setCamOpen(false);
    setCaptured('');
    setAiResult(null);
    setAiError('');
    setCamError('');
  };

  const handleOpenCam = () => {
    setCaptured('');
    setAiResult(null);
    setAiError('');
    setCamError('');
    setCamOpen(true);
  };

  const handleCaptureAndAnalyze = async () => {
    if (!videoRef.current) return;
    const frame = captureVideoFrame(videoRef.current, 640, 0.62);
    if (!frame) {
      setCamError('Gagal mengambil gambar dari kamera.');
      return;
    }
    stopStream();
    setCaptured(frame);
    setAnalyzing(true);
    setAiError('');
    setAiResult(null);
    try {
      const resp = await fetch('/api/ai/analyze-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: frame,
          context: aiContext || label,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setAiError(json?.error || 'Analisis AI gagal, namun foto tetap dapat digunakan.');
      } else {
        setAiResult({
          qualityOk: Boolean(json.qualityOk),
          category: String(json.category || 'Dokumentasi'),
          detectedAmount: Number(json.detectedAmount) || 0,
          summary: String(json.summary || ''),
        });
      }
    } catch {
      setAiError('Tidak dapat terhubung ke layanan AI. Foto tetap dapat digunakan.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleUsePhoto = () => {
    if (!captured) return;
    onChange(captured);
    if (aiResult) {
      setSavedAiSummary(aiResult);
      onAiResult?.(aiResult);
    }
    handleCloseCam();
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const compressed = await compressImageFile(file, 640, 0.58);
      onChange(compressed);
      setSavedAiSummary(null);
    } catch {
      // ignore invalid file
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">{label}</span>
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors">
          <Upload className="w-3.5 h-3.5" />
          {busy ? 'Memproses...' : 'Pilih Foto'}
          <input type="file" accept="image/*" onChange={handleFile} className="hidden" />
        </label>
        <button
          type="button"
          onClick={handleOpenCam}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-950/80 cursor-pointer transition-colors"
        >
          <Camera className="w-3.5 h-3.5" />
          Foto Live Kamera AI
        </button>
        {value && (
          <div className="flex items-center gap-2">
            <img
              src={value}
              alt="Pratinjau lampiran"
              referrerPolicy="no-referrer"
              className="w-10 h-10 object-cover rounded-lg border border-slate-200 dark:border-slate-700"
            />
            <button
              type="button"
              onClick={() => {
                onChange('');
                setSavedAiSummary(null);
              }}
              className="text-xs text-rose-600 hover:underline cursor-pointer"
            >
              Hapus
            </button>
          </div>
        )}
      </div>
      {value && savedAiSummary && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300">
          <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span className="font-semibold">{savedAiSummary.category}</span>
            {savedAiSummary.detectedAmount > 0 && (
              <span className="font-mono-num text-emerald-700 dark:text-emerald-400 ml-1.5">
                · {formatRp(savedAiSummary.detectedAmount)}
              </span>
            )}
            <p className="text-slate-600 dark:text-slate-400 mt-0.5">{savedAiSummary.summary}</p>
          </div>
        </div>
      )}
      <p className="text-[11px] text-slate-500">{hint}</p>

      <Modal open={camOpen} title={`Kamera AI · ${label}`} onClose={handleCloseCam} wide>
        <div className="space-y-4">
          {!captured ? (
            <>
              <div className="relative bg-slate-950 rounded-xl overflow-hidden aspect-video flex items-center justify-center border border-slate-800">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${facing === 'user' ? 'scale-x-[-1]' : ''} ${streamReady ? 'opacity-100' : 'opacity-0'}`}
                />
                {!streamReady && !camError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 text-xs gap-2">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Membuka kamera perangkat...</span>
                  </div>
                )}
                {camError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-rose-300 text-xs px-6 text-center gap-2">
                    <AlertCircle className="w-6 h-6" />
                    <span>{camError}</span>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
                  className={btnSecondary}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Kamera {facing === 'environment' ? 'Belakang' : 'Depan'}
                </button>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={handleCloseCam} className={btnSecondary}>
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={!streamReady}
                    onClick={() => void handleCaptureAndAnalyze()}
                    className={btnPrimary}
                  >
                    <Camera className="w-4 h-4" />
                    Ambil Foto &amp; Analisis AI
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="bg-slate-950 rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center max-h-[50vh]">
                <img
                  src={captured}
                  alt="Hasil foto live"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[50vh] object-contain"
                />
              </div>

              {analyzing && (
                <div className="flex items-center gap-2.5 px-4 py-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-xs text-blue-800 dark:text-blue-200">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>AI sedang memeriksa kejelasan foto dan membaca informasi bukti...</span>
                </div>
              )}

              {aiError && !analyzing && (
                <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{aiError}</span>
                </div>
              )}

              {aiResult && !analyzing && (
                <div
                  className={`p-4 rounded-lg border text-xs space-y-2 ${
                    aiResult.qualityOk
                      ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                      Hasil Analisis AI
                    </span>
                    <StatusText
                      label={aiResult.qualityOk ? 'Kualitas Jelas' : 'Perlu Foto Ulang / Cek Ulang'}
                      tone={aiResult.qualityOk ? 'success' : 'warning'}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <div>
                      <p className="text-[11px] text-slate-500">Kategori Terdeteksi</p>
                      <p className="font-medium text-slate-900 dark:text-slate-100">{aiResult.category}</p>
                    </div>
                    {aiResult.detectedAmount > 0 && (
                      <div>
                        <p className="text-[11px] text-slate-500">Nominal Terbaca</p>
                        <p className="font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatRp(aiResult.detectedAmount)}
                        </p>
                      </div>
                    )}
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                    {aiResult.summary}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setCaptured('');
                    setAiResult(null);
                    setAiError('');
                  }}
                  className={btnSecondary}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Foto Ulang
                </button>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={handleUsePhoto}
                  className={btnPrimary}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Gunakan Foto Ini
                </button>
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}

export function WaQuickModal({
  open,
  onClose,
  customerName,
  phone,
  module,
  refNumber,
  templateName,
  initialMessage,
  user,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  customerName: string;
  phone: string;
  module: string;
  refNumber: string;
  templateName: string;
  initialMessage: string;
  user: UserProfile;
  onSent: (msg: string) => void;
}) {
  const [targetPhone, setTargetPhone] = useState(phone);
  const [message, setMessage] = useState(initialMessage);
  const [saving, setSaving] = useState(false);

  const waUrl = buildWaUrl(targetPhone || phone, message || initialMessage);

  const handleLogSend = async () => {
    setSaving(true);
    try {
      const id = safeId('wa');
      await createRecord(
        'waLogs',
        id,
        {
          customerName: (customerName || 'Pelanggan').slice(0, 120),
          phone: (targetPhone || phone || '-').slice(0, 32),
          module,
          refNumber,
          templateName,
          message: message.slice(0, 1500),
          status: 'opened',
          sentBy: user.uid,
        },
        false
      );
      await writeAuditLog(user, 'SEND_WA', 'whatsapp', `Kirim WA ke ${customerName} (${refNumber})`, id);
      onSent('Riwayat pesan WhatsApp tercatat.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title={`Kirim WhatsApp · ${customerName}`} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Nomor WhatsApp Pelanggan">
          <input
            value={targetPhone || phone}
            onChange={(e) => setTargetPhone(e.target.value)}
            placeholder="081234567890"
            className={inputCls}
          />
        </Field>
        <Field label="Isi Pesan">
          <textarea
            rows={7}
            value={message || initialMessage}
            onChange={(e) => setMessage(e.target.value)}
            className={inputCls}
          />
        </Field>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className={btnSecondary}>
            Batal
          </button>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void handleLogSend()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4" />
            {saving ? 'Mencatat...' : 'Buka WhatsApp & Catat'}
          </a>
        </div>
      </div>
    </Modal>
  );
}

export function PrintButton({ label = 'Cetak' }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={btnSecondary}>
      <Printer className="w-4 h-4" />
      {label}
    </button>
  );
}
