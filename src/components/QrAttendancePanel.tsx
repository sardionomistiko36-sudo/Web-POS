import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  Camera,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  MapPin,
  Printer,
  QrCode,
  RefreshCw,
  Smartphone,
  Upload,
} from 'lucide-react';
import type { AttendanceRecord, CompanySetting, Employee, FaceSample, UserProfile } from '../types.ts';
import { createRecord, writeAuditLog } from '../lib/db.ts';
import {
  buildEmployeeQrUrl,
  buildKioskQrUrl,
  cleanOrigin,
  matchEmployeeFromQr,
  parseQrAttendancePayload,
  type QrPayloadInfo,
} from '../lib/qrAttendance.ts';
import {
  captureSafeVideoFrame,
  compressImageFile,
  haversineDistanceMeters,
  isTimeLate,
  nowTimeLabel,
  todayISO,
  safeId,
} from '../lib/utils.ts';
import { Field, StatusText, btnPrimary, btnSecondary, inputCls } from './UI.tsx';
import { EmployeeQrModal } from './EmployeeQrModal.tsx';

interface QrAttendancePanelProps {
  user: UserProfile;
  settings: CompanySetting;
  employees: Employee[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  initialQrLink?: QrPayloadInfo | null;
  onClearInitialQrLink?: () => void;
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

const ATT_STATUS_LABEL: Record<AttendanceRecord['status'], string> = {
  present: 'Hadir',
  late: 'Terlambat',
  manual_pending: 'Menunggu Admin',
  approved: 'Disetujui',
  rejected: 'Ditolak',
};

export function QrAttendancePanel({
  user,
  settings,
  employees,
  faceSamples,
  attendance,
  initialQrLink,
  onClearInitialQrLink,
  onReload,
  notify,
}: QrAttendancePanelProps) {
  const [subTab, setSubTab] = useState<'scan' | 'phone' | 'badges'>('scan');
  const [clockType, setClockType] = useState<'auto' | 'in' | 'out'>('auto');
  const [savePhoto, setSavePhoto] = useState(true);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState('');
  const [busy, setBusy] = useState(false);
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);
  const [scanCooldown, setScanCooldown] = useState(false);
  const [lastScanned, setLastScanned] = useState<{
    employee: Employee;
    type: 'in' | 'out';
    timeLabel: string;
    status: AttendanceRecord['status'];
    photoData: string;
  } | null>(null);

  // Mobile quick check-in state (when opened from phone QR scan URL)
  const [mobileEmpId, setMobileEmpId] = useState<string>('');
  const [mobileBanner, setMobileBanner] = useState(false);

  // Phone link / Kiosk QR settings
  const defaultOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const [baseOrigin, setBaseOrigin] = useState(defaultOrigin);
  const [kioskQrUrl, setKioskQrUrl] = useState('');
  const [badgeQrMap, setBadgeQrMap] = useState<Record<string, string>>({});
  const [selectedBadgeEmp, setSelectedBadgeEmp] = useState<Employee | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastDecodeAtRef = useRef<number>(0);
  const lockedRef = useRef(false);

  const canWrite = user.role !== 'viewer';
  const kioskLink = useMemo(() => buildKioskQrUrl(cleanOrigin(baseOrigin)), [baseOrigin]);
  const officeRadius = Math.max(10, Number(settings.officeRadiusMeters) || 150);
  const officeLat = typeof settings.officeLat === 'number' ? settings.officeLat : 0;
  const officeLng = typeof settings.officeLng === 'number' ? settings.officeLng : 0;
  const geofenceActive = Boolean(
    settings.geofenceEnabled &&
      Number.isFinite(officeLat) &&
      Number.isFinite(officeLng) &&
      (officeLat !== 0 || officeLng !== 0)
  );
  const distanceMeters =
    geofenceActive && gps
      ? Math.round(haversineDistanceMeters(gps.lat, gps.lng, officeLat, officeLng))
      : null;
  const insideGeofence = !geofenceActive || (distanceMeters !== null && distanceMeters <= officeRadius);

  // Pre-fill mobile check-in employee when launched via QR deep link
  useEffect(() => {
    if (!initialQrLink) return;
    setMobileBanner(true);
    setSubTab('scan');
    const matched = matchEmployeeFromQr(initialQrLink, employees);
    if (matched) {
      setMobileEmpId(matched.id);
    } else if (!mobileEmpId && employees[0]) {
      setMobileEmpId(employees[0].id);
    }
  }, [initialQrLink, employees, mobileEmpId]);

  // Generate Kiosk QR image
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(kioskLink, {
      width: 340,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setKioskQrUrl(url);
      })
      .catch(() => {
        if (active) setKioskQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [kioskLink]);

  // Generate Employee Badge QR images when Badges sub-tab is active
  useEffect(() => {
    if (subTab !== 'badges') return;
    let active = true;
    Promise.all(
      employees.map(async (emp) => {
        const url = buildEmployeeQrUrl(cleanOrigin(baseOrigin), emp);
        const dataUrl = await QRCode.toDataURL(url, {
          width: 220,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        return [emp.id, dataUrl] as const;
      })
    )
      .then((entries) => {
        if (!active) return;
        const map: Record<string, string> = {};
        for (const [id, dataUrl] of entries) map[id] = dataUrl;
        setBadgeQrMap(map);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [subTab, employees, baseOrigin]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCamActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const fetchGps = () => {
    if (!navigator.geolocation) {
      notify('error', 'Perangkat tidak mendukung GPS.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
        notify('success', 'Lokasi GPS berhasil diambil.');
      },
      () => notify('error', 'Izin lokasi ditolak.')
    );
  };

  const resolveClockType = useCallback(
    (empId: string): { type: 'in' | 'out'; alreadyComplete: boolean } => {
      const today = todayISO();
      const todayLogs = attendance.filter((a) => a.employeeId === empId && a.date === today && a.status !== 'rejected');
      const hasIn = todayLogs.some((a) => a.type === 'in');
      const hasOut = todayLogs.some((a) => a.type === 'out');

      if (clockType === 'in') return { type: 'in', alreadyComplete: hasIn };
      if (clockType === 'out') return { type: 'out', alreadyComplete: hasOut };
      if (!hasIn) return { type: 'in', alreadyComplete: false };
      if (!hasOut) return { type: 'out', alreadyComplete: false };
      return { type: 'out', alreadyComplete: true };
    },
    [attendance, clockType]
  );

  const recordQrAttendance = useCallback(
    async (emp: Employee, frameData: string, sourceLabel: string) => {
      if (!canWrite) {
        notify('error', 'Akun hanya-lihat (Viewer) tidak dapat mencatat absensi.');
        return;
      }
      if (emp.status === 'nonaktif') {
        notify('error', `Karyawan ${emp.name} berstatus nonaktif.`);
        return;
      }
      if (geofenceActive) {
        if (!gps) {
          notify('error', 'Geofence aktif: klik Ambil GPS terlebih dahulu untuk verifikasi lokasi absensi.');
          return;
        }
        if (distanceMeters === null || distanceMeters > officeRadius) {
          notify('error', `Di luar radius absensi (${distanceMeters ?? '-'}m / maks. ${officeRadius}m).`);
          return;
        }
      }
      const { type: resolvedType, alreadyComplete } = resolveClockType(emp.id);
      if (alreadyComplete) {
        notify(
          'error',
          `${emp.name} sudah mencatat absensi ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} hari ini.`
        );
        return;
      }

      const timeLabel = nowTimeLabel();
      const late =
        resolvedType === 'in' &&
        isTimeLate(timeLabel, settings.workStart || '08:00', settings.lateToleranceMin || 15);
      const status: AttendanceRecord['status'] = late ? 'late' : 'present';
      const safePhoto = savePhoto && frameData && frameData.length <= 178000 ? frameData : '';
      const id = safeId('att');

      setBusy(true);
      try {
        await createRecord('attendance', id, {
          employeeId: emp.id,
          employeeName: emp.name,
          date: todayISO(),
          type: resolvedType,
          timeLabel,
          status,
          method: 'qr_code',
          confidence: 100,
          livenessOk: true,
          aiSummary: `${sourceLabel} (${emp.employeeNo})`.slice(0, 300),
          gpsLat: gps?.lat ?? 0,
          gpsLng: gps?.lng ?? 0,
          photoData: safePhoto,
          recordedBy: user.uid,
        });
        await writeAuditLog(
          user,
          `QR_ATTENDANCE_${resolvedType.toUpperCase()}`,
          'absensi',
          `${emp.name} [${emp.employeeNo}] via QR Code (${status}${safePhoto ? ', foto tersimpan' : ''})`,
          id
        );
        setLastScanned({
          employee: emp,
          type: resolvedType,
          timeLabel,
          status,
          photoData: safePhoto,
        });
        await onReload();
        notify(
          'success',
          `Absensi QR ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} tercatat untuk ${emp.name} (${timeLabel}${status === 'late' ? ' · Terlambat' : ''}).`
        );
      } catch {
        notify('error', 'Gagal menyimpan absensi QR ke database.');
      } finally {
        setBusy(false);
      }
    },
    [
      canWrite,
      distanceMeters,
      geofenceActive,
      gps,
      notify,
      officeRadius,
      onReload,
      resolveClockType,
      savePhoto,
      settings.lateToleranceMin,
      settings.workStart,
      user,
    ]
  );

  const handleDecodedQrText = useCallback(
    async (raw: string, frameData: string) => {
      if (lockedRef.current) return;
      const parsed = parseQrAttendancePayload(raw);
      if (!parsed) {
        notify('error', 'QR Code tidak dikenali sebagai kode absensi karyawan.');
        return;
      }

      lockedRef.current = true;
      setScanCooldown(true);

      const matched = matchEmployeeFromQr(parsed, employees);
      if (matched) {
        await recordQrAttendance(matched, frameData, 'Absensi Scan QR Kamera');
      } else if (parsed.kiosk) {
        stopCamera();
        setMobileBanner(true);
        notify('success', 'QR Kiosk Absensi terdeteksi. Pilih nama karyawan untuk mencatat absensi.');
      } else {
        notify('error', 'Karyawan dari QR Code tidak ditemukan di database.');
      }

      window.setTimeout(() => {
        lockedRef.current = false;
        setScanCooldown(false);
      }, 3000);
    },
    [employees, notify, recordQrAttendance, stopCamera]
  );

  const handleDecodedRef = useRef(handleDecodedQrText);
  handleDecodedRef.current = handleDecodedQrText;

  const startScannerLoop = useCallback(() => {
    const tick = () => {
      if (!streamRef.current || !videoRef.current || !canvasRef.current) return;
      const video = videoRef.current;
      const now = performance.now();
      if (video.readyState === video.HAVE_ENOUGH_DATA && now - lastDecodeAtRef.current >= 180 && !lockedRef.current) {
        lastDecodeAtRef.current = now;
        const canvas = canvasRef.current;
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (w > 0 && h > 0) {
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const imageData = ctx.getImageData(0, 0, w, h);
            const code = jsQR(imageData.data, imageData.width, imageData.height, {
              inversionAttempts: 'dontInvert',
            });
            if (code?.data) {
              const frame = captureSafeVideoFrame(video, 170000);
              void handleDecodedRef.current(code.data, frame);
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const startCamera = async (mode: 'environment' | 'user' = facing) => {
    stopCamera();
    setCamError('');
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
          void videoRef.current
            .play()
            .then(() => startScannerLoop())
            .catch(() => startScannerLoop());
        }
      }, 80);
    } catch {
      setCamError('Izin kamera ditolak atau kamera tidak tersedia. Pastikan izin kamera aktif.');
    }
  };

  const handleSwitchFacing = () => {
    const next = facing === 'environment' ? 'user' : 'environment';
    setFacing(next);
    if (camActive) void startCamera(next);
  };

  const handleScanQrImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 960, 0.9);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (!code?.data) {
          notify('error', 'QR Code tidak ditemukan pada gambar tersebut.');
          return;
        }
        void handleDecodedQrText(code.data, dataUrl.length <= 170000 ? dataUrl : '');
      };
      img.src = dataUrl;
    } catch {
      notify('error', 'Gagal membaca gambar QR Code.');
    } finally {
      e.target.value = '';
    }
  };

  const handleMobileCheckIn = async () => {
    const emp = employees.find((e) => e.id === mobileEmpId);
    if (!emp) {
      notify('error', 'Pilih nama karyawan terlebih dahulu.');
      return;
    }
    const frame = camActive && videoRef.current ? captureSafeVideoFrame(videoRef.current, 170000) : '';
    await recordQrAttendance(emp, frame, 'Absensi QR Handphone');
    if (onClearInitialQrLink) onClearInitialQrLink();
  };

  const handleCopyKioskLink = async () => {
    try {
      await navigator.clipboard.writeText(kioskLink);
      notify('success', 'Link absensi QR Handphone disalin.');
    } catch {
      notify('error', 'Gagal menyalin link.');
    }
  };

  const handleDownloadKioskQr = () => {
    if (!kioskQrUrl) return;
    const a = document.createElement('a');
    a.href = kioskQrUrl;
    a.download = `qr-kiosk-absensi-${settings.businessName.replace(/\s+/g, '-').toLowerCase()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const recentQrLogs = useMemo(
    () =>
      attendance
        .filter((a) => a.method === 'qr_code')
        .sort((a, b) => `${b.date} ${b.timeLabel}`.localeCompare(`${a.date} ${a.timeLabel}`))
        .slice(0, 6),
    [attendance]
  );

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        {(
          [
            ['scan', 'Scan QR Kamera'],
            ['phone', 'Hubungkan Handphone (QR Kiosk)'],
            ['badges', `Kartu QR Karyawan (${employees.length})`],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              if (k !== 'scan') stopCamera();
              setSubTab(k);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
              subTab === k
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Mobile deep-link check-in banner */}
      {mobileBanner && subTab === 'scan' && (
        <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/80 dark:bg-blue-950/40 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-blue-900 dark:text-blue-200">
              <Smartphone className="w-4 h-4 shrink-0" />
              <p className="text-xs font-semibold">Mode Absensi Cepat Handphone (Terhubung via QR Code)</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileBanner(false);
                if (onClearInitialQrLink) onClearInitialQrLink();
              }}
              className="text-[11px] text-blue-700 dark:text-blue-300 hover:underline cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <Field label="Pilih Nama Karyawan">
              <select value={mobileEmpId} onChange={(e) => setMobileEmpId(e.target.value)} className={inputCls}>
                <option value="">-- Pilih Karyawan --</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeNo} · {e.name}
                  </option>
                ))}
              </select>
            </Field>
            <button
              type="button"
              onClick={() => void handleMobileCheckIn()}
              disabled={busy || !mobileEmpId || !canWrite}
              className={`${btnPrimary} w-full`}
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Catat Absensi QR Sekarang
            </button>
            <button type="button" onClick={fetchGps} className={`${btnSecondary} w-full`}>
              <MapPin className="w-4 h-4" />
              {gps ? `${gps.lat}, ${gps.lng}` : 'Ambil Lokasi GPS'}
            </button>
          </div>
          {geofenceActive && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
                !gps
                  ? 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                  : insideGeofence
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                    : 'border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
              }`}
            >
              <span>
                Geofence maks. <span className="font-mono-num">{officeRadius}m</span>
                {distanceMeters !== null ? (
                  <>
                    {' '}· Jarak <span className="font-mono-num font-semibold">{distanceMeters}m</span>
                  </>
                ) : null}
              </span>
              <StatusText
                label={!gps ? 'GPS Belum Diambil' : insideGeofence ? 'Di Dalam Area' : 'Di Luar Area'}
                tone={!gps ? 'warning' : insideGeofence ? 'success' : 'danger'}
              />
            </div>
          )}
        </div>
      )}

      {subTab === 'scan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Camera QR Scanner */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="aspect-video bg-slate-950 rounded-lg overflow-hidden relative flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${facing === 'user' ? 'scale-x-[-1]' : ''} ${camActive ? '' : 'hidden'}`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {!camActive && (
                <div className="text-center text-slate-400 p-6">
                  <QrCode className="w-12 h-12 mx-auto mb-2 opacity-60" />
                  <p className="text-xs">Kamera scanner QR belum aktif</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Klik Aktifkan Kamera lalu arahkan ke Kartu QR Karyawan atau QR di layar HP
                  </p>
                </div>
              )}

              {camActive && (
                <>
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-48 h-48 sm:w-56 sm:h-56 border-2 border-emerald-400/90 rounded-2xl shadow-[0_0_0_9999px_rgba(2,6,23,0.4)]" />
                  </div>
                  <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-950/75 text-white text-[11px] font-medium">
                    <QrCode className="w-3.5 h-3.5 text-emerald-400" />
                    {busy ? 'Menyimpan absensi...' : scanCooldown ? 'QR terbaca · jeda 3 dtk...' : 'Arahkan kamera ke QR Code'}
                  </div>
                </>
              )}
            </div>

            {camError && <p className="text-xs text-rose-600">{camError}</p>}

            <div className="flex flex-wrap items-center gap-2">
              {!camActive ? (
                <button type="button" onClick={() => void startCamera(facing)} className={btnPrimary}>
                  <Camera className="w-4 h-4" />
                  Aktifkan Kamera Scanner QR
                </button>
              ) : (
                <>
                  <button type="button" onClick={handleSwitchFacing} className={btnSecondary}>
                    <RefreshCw className="w-4 h-4" />
                    Kamera {facing === 'environment' ? 'Depan' : 'Belakang'}
                  </button>
                  <button type="button" onClick={stopCamera} className={btnSecondary}>
                    Matikan Kamera
                  </button>
                </>
              )}
              <label className={`${btnSecondary} ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
                <Upload className="w-4 h-4" />
                Scan dari Gambar
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleScanQrImageFile}
                  className="hidden"
                  disabled={busy}
                />
              </label>
              <button type="button" onClick={fetchGps} className={btnSecondary}>
                <MapPin className="w-4 h-4" />
                {gps ? `${gps.lat}, ${gps.lng}` : 'Ambil GPS'}
              </button>
            </div>

            {geofenceActive && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-xs ${
                  !gps
                    ? 'border-amber-200 dark:border-amber-900 bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                    : insideGeofence
                      ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                      : 'border-rose-200 dark:border-rose-900 bg-rose-50/80 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    <strong>Geofence GPS Aktif</strong> · Radius maks.{' '}
                    <span className="font-mono-num">{officeRadius}m</span>
                    {distanceMeters !== null ? (
                      <>
                        {' '}· Jarak saat ini <span className="font-mono-num font-semibold">{distanceMeters}m</span>
                      </>
                    ) : null}
                  </span>
                </div>
                <StatusText
                  label={!gps ? 'GPS Belum Diambil' : insideGeofence ? 'Di Dalam Area' : 'Di Luar Area'}
                  tone={!gps ? 'warning' : insideGeofence ? 'success' : 'danger'}
                />
              </div>
            )}
          </div>

          {/* Right control & result column */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Jenis Absensi QR</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['auto', 'Otomatis'],
                    ['in', 'Masuk'],
                    ['out', 'Pulang'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setClockType(val)}
                    className={`py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                      clockType === val
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={savePhoto}
                onChange={(e) => setSavePhoto(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <strong className="text-blue-800 dark:text-blue-300">Simpan Foto Kamera Saat Scan QR</strong> — Bukti tangkapan kamera ikut tersimpan di riwayat &amp; rekap database absensi.
              </span>
            </label>

            {lastScanned && (
              <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                    Absensi QR Berhasil Tersimpan
                  </span>
                  <StatusText
                    label={ATT_STATUS_LABEL[lastScanned.status]}
                    tone={lastScanned.status === 'late' ? 'warning' : 'success'}
                  />
                </div>
                <div className="flex items-center gap-3">
                  {lastScanned.photoData && (
                    <img
                      src={lastScanned.photoData}
                      alt={lastScanned.employee.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-lg object-cover border border-emerald-300 dark:border-emerald-800 shrink-0"
                    />
                  )}
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {lastScanned.employee.name} ({lastScanned.employee.employeeNo})
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {lastScanned.employee.position} · Absen {lastScanned.type === 'in' ? 'Masuk' : 'Pulang'}
                    </p>
                    <p className="font-mono-num text-[11px] text-slate-600 dark:text-slate-300">
                      Jam {lastScanned.timeLabel} · Metode QR Code
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Scan QR Terbaru ({recentQrLogs.length})
              </p>
              {recentQrLogs.length === 0 ? (
                <p className="text-[11px] text-slate-400">Belum ada absensi via QR Code.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentQrLogs.map((a) => (
                    <div key={a.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{a.employeeName}</p>
                        <p className="font-mono-num text-[11px] text-slate-500">
                          {a.date} · {a.timeLabel} ({a.type === 'in' ? 'Masuk' : 'Pulang'})
                        </p>
                      </div>
                      <StatusText
                        label={ATT_STATUS_LABEL[a.status]}
                        tone={a.status === 'late' ? 'warning' : 'success'}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'phone' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center space-y-4">
            <div className="receipt-print-target bg-white text-slate-900 border border-dashed border-slate-300 rounded-xl p-6 space-y-3">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                {settings.businessName}
              </p>
              <h3 className="font-display text-lg font-bold text-slate-900">
                Scan QR Absensi Karyawan
              </h3>
              {kioskQrUrl && (
                <img
                  src={kioskQrUrl}
                  alt="QR Code Kiosk Absensi HP"
                  className="w-60 h-60 mx-auto rounded-lg border border-slate-200 p-2 bg-white"
                />
              )}
              <p className="text-xs text-slate-600 max-w-xs mx-auto">
                Arahkan kamera handphone ke QR Code ini untuk membuka absensi cepat &amp; langsung tersimpan ke database.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 no-print">
              <button type="button" onClick={handleCopyKioskLink} className={btnSecondary}>
                <Copy className="w-4 h-4" />
                Salin Link HP
              </button>
              <button type="button" onClick={handleDownloadKioskQr} disabled={!kioskQrUrl} className={btnSecondary}>
                <Download className="w-4 h-4" />
                Unduh PNG
              </button>
              <button
                type="button"
                onClick={() => {
                  document.body.classList.add('print-receipt-mode');
                  const cleanup = () => {
                    document.body.classList.remove('print-receipt-mode');
                    window.removeEventListener('afterprint', cleanup);
                  };
                  window.addEventListener('afterprint', cleanup);
                  window.setTimeout(() => {
                    window.print();
                    window.setTimeout(cleanup, 1200);
                  }, 40);
                }}
                className={btnPrimary}
              >
                <Printer className="w-4 h-4" />
                Cetak QR Kiosk
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cara Menghubungkan dengan Handphone
            </h3>
            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-2.5 list-decimal list-inside leading-relaxed">
              <li>Cetak atau tampilkan <strong>QR Code Kiosk</strong> di samping pada meja kasir/pintu masuk.</li>
              <li>Karyawan membuka <strong>Kamera Handphone</strong> (Android/iPhone) dan mengarahkan ke QR Code.</li>
              <li>Tautan akan membuka halaman <strong>Absensi Cepat QR</strong> di browser HP (login sekali saja di HP karyawan).</li>
              <li>Ambil foto kamera / lokasi GPS lalu tekan <strong>Catat Absensi QR Sekarang</strong> — otomatis masuk ke database absensi, rekap karyawan, dan laporan.</li>
            </ol>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <Field
                label="Alamat URL Aplikasi untuk QR Code"
                hint="Gunakan alamat Shared App atau domain publik agar bisa dibuka dari jaringan HP lain."
              >
                <input
                  value={baseOrigin}
                  onChange={(e) => setBaseOrigin(e.target.value)}
                  placeholder="https://domain-aplikasi-anda"
                  className={inputCls}
                />
              </Field>
              <p className="font-mono-num text-[11px] text-slate-500 break-all bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                {kioskLink}
              </p>
            </div>
          </div>
        </div>
      )}

      {subTab === 'badges' && (
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Setiap karyawan memiliki <strong>Kartu QR Code unik</strong> yang terhubung ke database karyawan. Unduh atau cetak agar karyawan dapat menyimpannya di HP lalu dipindai di tab <strong>Scan QR Kamera</strong>.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {employees.length === 0 ? (
              <div className="col-span-full py-10 text-center text-xs text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                Belum ada data karyawan di database.
              </div>
            ) : (
              employees.map((emp) => {
                const thumb = faceSamples.find((s) => s.employeeId === emp.id)?.imageData;
                const qrImg = badgeQrMap[emp.id];
                return (
                  <div
                    key={emp.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-4"
                  >
                    <div className="w-20 h-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-1 shrink-0 flex items-center justify-center">
                      {qrImg ? (
                        <img src={qrImg} alt={`QR ${emp.name}`} className="w-full h-full object-contain" />
                      ) : (
                        <QrCode className="w-8 h-8 text-slate-300" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        {thumb && (
                          <img
                            src={thumb}
                            alt={emp.name}
                            referrerPolicy="no-referrer"
                            className="w-5 h-5 rounded-full object-cover shrink-0"
                          />
                        )}
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {emp.name}
                        </p>
                      </div>
                      <p className="font-mono-num text-[11px] text-blue-700 dark:text-blue-400">{emp.employeeNo}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {emp.position} · {emp.department}
                      </p>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => setSelectedBadgeEmp(emp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          Lihat / Cetak Kartu
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      <EmployeeQrModal
        open={Boolean(selectedBadgeEmp)}
        employee={selectedBadgeEmp}
        settings={settings}
        onClose={() => setSelectedBadgeEmp(null)}
        notify={notify}
      />
    </div>
  );
}
