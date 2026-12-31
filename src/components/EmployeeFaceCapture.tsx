import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { FaceSample } from '../types.ts';
import { captureVideoFrame, compressImageFile } from '../lib/utils.ts';
import { StatusText, btnPrimary, btnSecondary } from './UI.tsx';

export interface FaceInspectResult {
  suitable: boolean;
  faceCount: number;
  livenessLikely: boolean;
  qualityScore: number;
  descriptorNote: string;
  feedback: string;
}

export interface PendingFaceSample {
  imageData: string;
  inspect: FaceInspectResult;
}

interface Props {
  employeeName: string;
  existingSamples: FaceSample[];
  pendingSample: PendingFaceSample | null;
  onPendingChange: (sample: PendingFaceSample | null) => void;
  consentChecked: boolean;
  onConsentChange: (checked: boolean) => void;
  onDeleteExisting?: (sample: FaceSample) => Promise<void>;
  disabled?: boolean;
}

export function EmployeeFaceCapture({
  employeeName,
  existingSamples,
  pendingSample,
  onPendingChange,
  consentChecked,
  onConsentChange,
  onDeleteExisting,
  disabled = false,
}: Props) {
  const [camActive, setCamActive] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [streamReady, setStreamReady] = useState(false);
  const [camError, setCamError] = useState('');
  const [captured, setCaptured] = useState(pendingSample?.imageData || '');
  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState('');
  const [inspectResult, setInspectResult] = useState<FaceInspectResult | null>(
    pendingSample?.inspect || null
  );
  const [deletingId, setDeletingId] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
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
    setCamActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const startCamera = async (mode: 'user' | 'environment' = facing) => {
    stopCamera();
    setCamError('');
    setAiError('');
    setCaptured('');
    setInspectResult(null);
    onPendingChange(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('Peramban tidak mendukung akses kamera.');
        return;
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: mode }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      setCamActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
          setStreamReady(true);
        }
      }, 60);
    } catch {
      setCamError('Izin kamera ditolak atau kamera tidak tersedia di perangkat ini.');
    }
  };

  const runAiInspect = async (imageData: string) => {
    setAnalyzing(true);
    setAiError('');
    setInspectResult(null);
    onPendingChange(null);
    try {
      const resp = await fetch('/api/ai/inspect-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: imageData,
          employeeName: employeeName.trim() || 'Karyawan',
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setAiError(json?.error || 'Analisis deteksi wajah AI gagal.');
        return;
      }
      const res: FaceInspectResult = {
        suitable: Boolean(json.suitable),
        faceCount: Number(json.faceCount) || 0,
        livenessLikely: Boolean(json.livenessLikely),
        qualityScore: Math.round(Number(json.qualityScore) || 0),
        descriptorNote: String(json.descriptorNote || ''),
        feedback: String(json.feedback || ''),
      };
      setInspectResult(res);
      if (res.suitable) {
        onPendingChange({ imageData, inspect: res });
      }
    } catch {
      setAiError('Tidak dapat terhubung ke layanan deteksi wajah AI.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCaptureAndDetect = async () => {
    if (!videoRef.current) return;
    const frame = captureVideoFrame(videoRef.current, 480, 0.58);
    if (!frame) {
      setCamError('Gagal mengambil gambar dari kamera.');
      return;
    }
    stopCamera();
    setCaptured(frame);
    await runAiInspect(frame);
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    setCamError('');
    setAiError('');
    try {
      const compressed = await compressImageFile(file, 480, 0.58);
      setCaptured(compressed);
      await runAiInspect(compressed);
    } catch {
      setAiError('File gambar tidak valid atau gagal diproses.');
    } finally {
      e.target.value = '';
    }
  };

  const handleResetCapture = () => {
    stopCamera();
    setCaptured('');
    setInspectResult(null);
    setAiError('');
    setCamError('');
    onPendingChange(null);
  };

  const handleSwitchFacing = () => {
    const next = facing === 'user' ? 'environment' : 'user';
    setFacing(next);
    if (camActive) {
      void startCamera(next);
    }
  };

  const handleDeleteSample = async (sample: FaceSample) => {
    if (!onDeleteExisting) return;
    setDeletingId(sample.id);
    try {
      await onDeleteExisting(sample);
    } finally {
      setDeletingId('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
        <Sparkles className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Gunakan kamera live atau unggah foto wajah karyawan. Sistem AI akan mendeteksi jumlah
          wajah, keaslian (liveness), dan kualitas pencahayaan sebelum didaftarkan untuk Absensi AI.
        </p>
      </div>

      {/* Camera / Preview Box */}
      <div className="aspect-video bg-slate-950 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 relative flex items-center justify-center">
        {camActive ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${facing === 'user' ? 'scale-x-[-1]' : ''}`}
          />
        ) : captured ? (
          <img
            src={captured}
            alt="Foto deteksi wajah AI"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain bg-slate-950"
          />
        ) : (
          <div className="text-center text-slate-400 p-6">
            <Camera className="w-9 h-9 mx-auto mb-2 opacity-60" />
            <p className="text-xs">Kamera belum aktif. Klik Aktifkan Kamera atau Pilih Foto.</p>
          </div>
        )}
        {analyzing && (
          <div className="absolute inset-0 bg-slate-950/65 flex flex-col items-center justify-center gap-2 text-white text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
            <span>Menjalankan Deteksi Wajah AI...</span>
          </div>
        )}
      </div>

      {camError && (
        <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-400">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{camError}</span>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        {!camActive ? (
          <>
            <button
              type="button"
              disabled={disabled || analyzing}
              onClick={() => void startCamera(facing)}
              className={btnPrimary}
            >
              <Camera className="w-4 h-4" />
              {captured ? 'Foto Ulang Kamera' : 'Aktifkan Kamera'}
            </button>
            <label
              className={`${btnSecondary} ${disabled || analyzing ? 'opacity-50 pointer-events-none' : ''}`}
            >
              <Upload className="w-4 h-4" />
              Pilih Foto
              <input
                type="file"
                accept="image/*"
                onChange={handleUploadFile}
                className="hidden"
                disabled={disabled || analyzing}
              />
            </label>
            {captured && (
              <button
                type="button"
                disabled={disabled || analyzing}
                onClick={handleResetCapture}
                className={btnSecondary}
              >
                Hapus Pratinjau
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={disabled || analyzing || !streamReady}
              onClick={() => void handleCaptureAndDetect()}
              className={btnPrimary}
            >
              <ShieldCheck className="w-4 h-4" />
              Ambil Foto &amp; Deteksi Wajah AI
            </button>
            <button type="button" onClick={handleSwitchFacing} className={btnSecondary}>
              <RefreshCw className="w-3.5 h-3.5" />
              Kamera {facing === 'user' ? 'Belakang' : 'Depan'}
            </button>
            <button type="button" onClick={stopCamera} className={btnSecondary}>
              Matikan Kamera
            </button>
          </>
        )}
      </div>

      {/* AI Error */}
      {aiError && !analyzing && (
        <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{aiError}</span>
        </div>
      )}

      {/* AI Inspection Result */}
      {inspectResult && !analyzing && (
        <div
          className={`p-4 rounded-xl border text-xs space-y-2.5 ${
            inspectResult.suitable
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30'
              : 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              {inspectResult.suitable ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600" />
              )}
              Hasil Deteksi Wajah AI
            </span>
            <StatusText
              label={inspectResult.suitable ? 'Layak Didaftarkan' : 'Perlu Foto Ulang'}
              tone={inspectResult.suitable ? 'success' : 'warning'}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <div>
              <p className="text-[11px] text-slate-500">Jumlah Wajah</p>
              <p className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                {inspectResult.faceCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Uji Keaslian</p>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {inspectResult.livenessLikely ? 'Wajah Asli' : 'Indikasi Spoof'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Skor Kualitas</p>
              <p className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                {inspectResult.qualityScore}%
              </p>
            </div>
          </div>

          {inspectResult.descriptorNote && (
            <p className="text-slate-700 dark:text-slate-300 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
              <span className="font-medium">Ciri Visual:</span> {inspectResult.descriptorNote}
            </p>
          )}
          <p className="text-slate-600 dark:text-slate-400">{inspectResult.feedback}</p>
        </div>
      )}

      {/* Biometric Consent Checkbox */}
      <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
        <input
          type="checkbox"
          checked={consentChecked}
          onChange={(e) => onConsentChange(e.target.checked)}
          className="mt-0.5"
        />
        <span>
          Karyawan telah memberikan persetujuan penyimpanan data biometrik wajah untuk keperluan
          Deteksi Wajah &amp; Absensi AI internal.
        </span>
      </label>

      {pendingSample && !consentChecked && (
        <p className="text-[11px] text-amber-700 dark:text-amber-400">
          Centang persetujuan biometrik di atas agar sampel wajah baru ikut disimpan saat menekan
          Simpan.
        </p>
      )}

      {/* Existing Saved Face Samples (Edit mode) */}
      {existingSamples.length > 0 && (
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Sampel Wajah Tersimpan ({existingSamples.length})
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {existingSamples.map((s) => (
              <div
                key={s.id}
                className="flex items-start gap-3 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40"
              >
                <img
                  src={s.imageData}
                  alt={`Sampel wajah #${s.sampleIndex}`}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 object-cover rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    Sampel #{s.sampleIndex}
                  </p>
                  <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                    {s.descriptorNote || 'Terdaftar untuk absensi AI'}
                  </p>
                </div>
                {onDeleteExisting && (
                  <button
                    type="button"
                    disabled={deletingId === s.id}
                    onClick={() => void handleDeleteSample(s)}
                    title="Hapus sampel wajah"
                    className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {deletingId === s.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
