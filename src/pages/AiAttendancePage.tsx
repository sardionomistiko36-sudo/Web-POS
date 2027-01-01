import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  Image as ImageIcon,
  Loader2,
  MapPin,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AttendanceRecord,
  CompanySetting,
  Employee,
  FaceSample,
  LeaveRequest,
  UserProfile,
} from '../types.ts';
import { createRecord, updateRecord, writeAuditLog } from '../lib/db.ts';
import {
  captureSafeVideoFrame,
  compressImageFile,
  exportToCsv,
  formatDateID,
  haversineDistanceMeters,
  isTimeLate,
  nowTimeLabel,
  safeId,
  todayISO,
} from '../lib/utils.ts';
import {
  Field,
  Modal,
  PageHeader,
  StatusText,
  btnPrimary,
  btnSecondary,
  inputCls,
  statusTone,
} from '../components/UI.tsx';
import { QrAttendancePanel } from '../components/QrAttendancePanel.tsx';
import type { QrPayloadInfo } from '../lib/qrAttendance.ts';

interface AttendanceProps {
  user: UserProfile;
  settings: CompanySetting;
  employees: Employee[];
  faceSamples: FaceSample[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  initialQrLink?: QrPayloadInfo | null;
  onClearInitialQrLink?: () => void;
  onReload: () => Promise<void>;
  notify: (type: 'success' | 'error', text: string) => void;
}

const AUTO_DETECT_ID = '__auto__';
const AUTO_SCAN_INTERVAL_SEC = 5;

const ATT_STATUS_LABEL: Record<AttendanceRecord['status'], string> = {
  present: 'Hadir',
  late: 'Terlambat',
  manual_pending: 'Menunggu Admin',
  approved: 'Disetujui',
  rejected: 'Ditolak',
};

export function AiAttendancePage({
  user,
  settings,
  employees,
  faceSamples,
  attendance,
  leaves,
  initialQrLink,
  onClearInitialQrLink,
  onReload,
  notify,
}: AttendanceProps) {
  const [tab, setTab] = useState<'clock' | 'qr' | 'register' | 'logs' | 'leave'>(() =>
    initialQrLink ? 'qr' : 'clock'
  );

  useEffect(() => {
    if (initialQrLink) {
      setTab('qr');
    }
  }, [initialQrLink]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>(() =>
    faceSamples.length > 0 ? AUTO_DETECT_ID : employees[0]?.id || ''
  );
  const [clockType, setClockType] = useState<'auto' | 'in' | 'out'>('auto');
  const [autoRecord, setAutoRecord] = useState(true);
  const [autoScanLive, setAutoScanLive] = useState(true);
  const [scanCountdown, setScanCountdown] = useState(AUTO_SCAN_INTERVAL_SEC);
  const [camActive, setCamActive] = useState(false);
  const [streamReady, setStreamReady] = useState(false);
  const [camError, setCamError] = useState('');
  const [snapshot, setSnapshot] = useState('');
  const [aiResult, setAiResult] = useState<{
    faceDetected: boolean;
    livenessOk: boolean;
    isMatch: boolean;
    matchedEmployeeId?: string;
    matchedEmployeeName?: string;
    confidence: number;
    summary: string;
    warning: string;
  } | null>(null);
  const [autoSavedInfo, setAutoSavedInfo] = useState<{
    employeeId: string;
    employeeName: string;
    employeeNo: string;
    position: string;
    type: 'in' | 'out';
    timeLabel: string;
    status: AttendanceRecord['status'];
    confidence: number;
    photoData: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);

  // Filters & photo viewer for Riwayat & Rekap tab
  const [logEmpFilter, setLogEmpFilter] = useState('');
  const [logFrom, setLogFrom] = useState(`${todayISO().slice(0, 7)}-01`);
  const [logTo, setLogTo] = useState(todayISO());
  const [previewAtt, setPreviewAtt] = useState<AttendanceRecord | null>(null);

  // Leave form
  const [leaveModal, setLeaveModal] = useState(false);
  const [leaveType, setLeaveType] = useState<'izin' | 'sakit' | 'cuti'>('izin');
  const [leaveStart, setLeaveStart] = useState(todayISO());
  const [leaveEnd, setLeaveEnd] = useState(todayISO());
  const [leaveReason, setLeaveReason] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;

  const isAdmin = user.role === 'super_admin' || user.role === 'admin';
  const canWrite = user.role !== 'viewer';
  const isAutoMode = tab === 'clock' && selectedEmpId === AUTO_DETECT_ID;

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

  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  // Keep selectedEmpId synced once async Firestore data loads
  useEffect(() => {
    if (tab === 'clock') {
      if (!selectedEmpId) {
        if (faceSamples.length > 0) setSelectedEmpId(AUTO_DETECT_ID);
        else if (employees[0]) setSelectedEmpId(employees[0].id);
      }
    } else if (selectedEmpId === AUTO_DETECT_ID && employees[0]) {
      setSelectedEmpId(employees[0].id);
    }
  }, [tab, faceSamples.length, employees, selectedEmpId]);

  const selectedEmp =
    employees.find((e) => e.id === selectedEmpId) ||
    (tab === 'register' || tab === 'leave' ? employees[0] : undefined);

  // Build unique latest valid face sample per active employee (max 10 for fast AI identification)
  const registeredCandidates = useMemo(
    () =>
      employees
        .filter((e) => e.status !== 'nonaktif')
        .map((emp) => {
          const sample = faceSamples.find(
            (s) => s.employeeId === emp.id && s.imageData && s.imageData.startsWith('data:image/')
          );
          if (!sample) return null;
          return { employeeId: emp.id, employeeName: emp.name, image: sample.imageData };
        })
        .filter((c): c is { employeeId: string; employeeName: string; image: string } => Boolean(c))
        .slice(0, 10),
    [employees, faceSamples]
  );

  // Sort attendance newest-first
  const sortedAttendance = useMemo(
    () =>
      [...attendance].sort((a, b) =>
        `${b.date || ''} ${b.timeLabel || ''}`.localeCompare(`${a.date || ''} ${a.timeLabel || ''}`)
      ),
    [attendance]
  );

  // Filtered attendance logs for Riwayat & Rekap tab
  const filteredAttendance = useMemo(
    () =>
      sortedAttendance.filter((a) => {
        if (logEmpFilter && a.employeeId !== logEmpFilter) return false;
        if (logFrom && (a.date || '') < logFrom) return false;
        if (logTo && (a.date || '') > logTo) return false;
        return true;
      }),
    [sortedAttendance, logEmpFilter, logFrom, logTo]
  );

  // Recap per employee connected directly to employees + faceSamples + attendance
  const employeeRecapRows = useMemo(() => {
    return employees.map((emp) => {
      const empLogs = filteredAttendance.filter((a) => a.employeeId === emp.id && a.status !== 'rejected');
      const inLogs = empLogs.filter((a) => a.type === 'in');
      const outLogs = empLogs.filter((a) => a.type === 'out');
      const presentCount = inLogs.filter((a) => a.status === 'present' || a.status === 'approved').length;
      const lateCount = inLogs.filter((a) => a.status === 'late').length;
      const pendingCount = empLogs.filter((a) => a.status === 'manual_pending').length;
      const photosCount = empLogs.filter((a) => Boolean(a.photoData)).length;
      const samplesCount = faceSamples.filter((s) => s.employeeId === emp.id).length;
      const sampleThumb = faceSamples.find((s) => s.employeeId === emp.id)?.imageData;
      const latestLog = empLogs[0];
      return {
        emp,
        samplesCount,
        thumb: sampleThumb || latestLog?.photoData || '',
        presentCount,
        lateCount,
        outCount: outLogs.length,
        pendingCount,
        photosCount,
        totalLogs: empLogs.length,
        latestLog,
      };
    });
  }, [employees, filteredAttendance, faceSamples]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamReady(false);
    setCamActive(false);
    setScanCountdown(AUTO_SCAN_INTERVAL_SEC);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const startCamera = async () => {
    stopCamera();
    setCamError('');
    setSnapshot('');
    setAiResult(null);
    setAutoSavedInfo(null);
    setScanCountdown(AUTO_SCAN_INTERVAL_SEC);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('Peramban tidak mendukung akses kamera.');
        return;
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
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
      }, 80);
    } catch {
      setCamError('Tidak dapat mengakses kamera perangkat. Pastikan izin kamera sudah aktif.');
    }
  };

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

  const resolveClockTypeForEmployee = (empId: string): { type: 'in' | 'out'; alreadyComplete: boolean } => {
    const today = todayISO();
    const todayLogs = attendance.filter((a) => a.employeeId === empId && a.date === today && a.status !== 'rejected');
    const hasIn = todayLogs.some((a) => a.type === 'in');
    const hasOut = todayLogs.some((a) => a.type === 'out');

    if (clockType === 'in') return { type: 'in', alreadyComplete: hasIn };
    if (clockType === 'out') return { type: 'out', alreadyComplete: hasOut };
    if (!hasIn) return { type: 'in', alreadyComplete: false };
    if (!hasOut) return { type: 'out', alreadyComplete: false };
    return { type: 'out', alreadyComplete: true };
  };

  const persistAttendanceRecord = async (opts: {
    employee: Employee;
    method: 'ai_face' | 'manual';
    type: 'in' | 'out';
    confidence: number;
    livenessOk: boolean;
    summary: string;
    frameData: string;
  }): Promise<{ status: AttendanceRecord['status']; timeLabel: string; safePhoto: string } | null> => {
    if (geofenceActive) {
      if (!gps) {
        notify('error', 'Geofence aktif: klik Ambil GPS terlebih dahulu untuk verifikasi lokasi absensi.');
        return null;
      }
      if (distanceMeters === null || distanceMeters > officeRadius) {
        notify(
          'error',
          `Di luar radius absensi (${distanceMeters ?? '-'}m / maks. ${officeRadius}m).`
        );
        return null;
      }
    }

    const timeLabel = nowTimeLabel();
    const late =
      opts.type === 'in' && isTimeLate(timeLabel, settings.workStart || '08:00', settings.lateToleranceMin || 15);
    const status: AttendanceRecord['status'] =
      opts.method === 'manual' ? 'manual_pending' : late ? 'late' : 'present';

    const safePhoto = opts.frameData && opts.frameData.length <= 178000 ? opts.frameData : '';
    const id = safeId('att');
    await createRecord('attendance', id, {
      employeeId: opts.employee.id,
      employeeName: opts.employee.name,
      date: todayISO(),
      type: opts.type,
      timeLabel,
      status,
      method: opts.method,
      confidence: Math.round(Number(opts.confidence || 0)),
      livenessOk: opts.livenessOk,
      aiSummary: (
        opts.summary || (opts.method === 'manual' ? 'Absensi manual menunggu persetujuan admin' : '')
      ).slice(0, 300),
      gpsLat: gps?.lat ?? 0,
      gpsLng: gps?.lng ?? 0,
      photoData: safePhoto,
      recordedBy: user.uid,
    });
    await writeAuditLog(
      user,
      `ATTENDANCE_${opts.type.toUpperCase()}`,
      'absensi',
      `${opts.employee.name} [${opts.employee.employeeNo}] (${opts.method}, ${status}${safePhoto ? ', foto tersimpan' : ''})`,
      id
    );
    return { status, timeLabel, safePhoto };
  };

  const handleCaptureAndVerify = async (fromAutoScan = false) => {
    if (!videoRef.current || busyRef.current) return;
    if (isAutoMode && registeredCandidates.length === 0) {
      if (!fromAutoScan) {
        notify(
          'error',
          isAdmin
            ? 'Belum ada sampel wajah terdaftar. Daftarkan wajah karyawan di tab Registrasi Wajah atau menu Karyawan.'
            : 'Data sampel wajah hanya dapat diakses oleh Admin/Super Admin untuk mode deteksi otomatis.'
        );
      }
      return;
    }
    if (!isAutoMode && !selectedEmp) {
      if (!fromAutoScan) notify('error', 'Pilih karyawan terlebih dahulu.');
      return;
    }

    const frame = captureSafeVideoFrame(videoRef.current, 170000);
    if (!frame) {
      if (!fromAutoScan) notify('error', 'Gagal mengambil gambar dari kamera.');
      return;
    }
    if (!fromAutoScan) setSnapshot(frame);
    setBusy(true);
    if (!fromAutoScan) {
      setAiResult(null);
      setAutoSavedInfo(null);
    }

    try {
      let result: {
        faceDetected: boolean;
        livenessOk: boolean;
        isMatch: boolean;
        matchedEmployeeId?: string;
        matchedEmployeeName?: string;
        confidence: number;
        summary: string;
        warning: string;
      };

      if (isAutoMode) {
        const resp = await fetch('/api/ai/identify-face', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            liveImage: frame,
            candidates: registeredCandidates,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          if (!fromAutoScan) notify('error', data.error || 'Identifikasi wajah otomatis AI gagal.');
          return;
        }
        result = data;
      } else {
        const refSample = faceSamples.find((s) => s.employeeId === selectedEmp!.id);
        const resp = await fetch('/api/ai/verify-face', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            employeeName: selectedEmp!.name,
            liveImage: frame,
            referenceImage: refSample?.imageData,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          if (!fromAutoScan) notify('error', data.error || 'Verifikasi AI gagal.');
          return;
        }
        result = {
          ...data,
          matchedEmployeeId: data.isMatch ? selectedEmp!.id : '',
          matchedEmployeeName: data.isMatch ? selectedEmp!.name : '',
        };
      }

      setSnapshot(frame);
      setAiResult(result);

      const matchedEmp = result.matchedEmployeeId
        ? employees.find((e) => e.id === result.matchedEmployeeId)
        : selectedEmp;

      if (
        autoRecord &&
        canWrite &&
        result.faceDetected &&
        result.livenessOk &&
        result.isMatch &&
        Number(result.confidence || 0) >= 65 &&
        matchedEmp
      ) {
        const { type: resolvedType, alreadyComplete } = resolveClockTypeForEmployee(matchedEmp.id);
        if (alreadyComplete) {
          notify(
            'error',
            `${matchedEmp.name} sudah mencatat absensi ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} hari ini.`
          );
          if (fromAutoScan) stopCamera();
          return;
        }

        const saved = await persistAttendanceRecord({
          employee: matchedEmp,
          method: 'ai_face',
          type: resolvedType,
          confidence: Number(result.confidence || 0),
          livenessOk: true,
          summary: result.summary,
          frameData: frame,
        });
        if (!saved) {
          if (fromAutoScan) setAutoScanLive(false);
          return;
        }
        setAutoSavedInfo({
          employeeId: matchedEmp.id,
          employeeName: matchedEmp.name,
          employeeNo: matchedEmp.employeeNo,
          position: matchedEmp.position,
          type: resolvedType,
          timeLabel: saved.timeLabel,
          status: saved.status,
          confidence: Number(result.confidence || 0),
          photoData: saved.safePhoto,
        });
        stopCamera();
        await onReload();
        notify(
          'success',
          `Presensi ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} & foto otomatis tersimpan untuk ${matchedEmp.name} (${saved.timeLabel}${saved.status === 'late' ? ' · Terlambat' : ''}).`
        );
      }
    } catch {
      if (!fromAutoScan) notify('error', 'Tidak dapat menghubungi layanan verifikasi AI.');
    } finally {
      setBusy(false);
      setScanCountdown(AUTO_SCAN_INTERVAL_SEC);
    }
  };

  // Ref keeps latest capture callback inside auto-scan interval without stale closures
  const captureRef = useRef(handleCaptureAndVerify);
  captureRef.current = handleCaptureAndVerify;

  useEffect(() => {
    const canAutoScan =
      tab === 'clock' &&
      camActive &&
      streamReady &&
      autoScanLive &&
      autoRecord &&
      canWrite &&
      !autoSavedInfo &&
      ((isAutoMode && registeredCandidates.length > 0) || (!isAutoMode && Boolean(selectedEmp)));

    if (!canAutoScan) {
      setScanCountdown(AUTO_SCAN_INTERVAL_SEC);
      return;
    }

    const timer = window.setInterval(() => {
      if (busyRef.current) return;
      setScanCountdown((prev) => {
        if (prev <= 1) {
          void captureRef.current(true);
          return AUTO_SCAN_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [tab, camActive, streamReady, autoScanLive, autoRecord, canWrite, autoSavedInfo, isAutoMode, registeredCandidates.length, selectedEmp]);

  const handleSaveAttendance = async (method: 'ai_face' | 'manual') => {
    let targetEmp: Employee | undefined;
    if (method === 'ai_face' && aiResult?.matchedEmployeeId) {
      targetEmp = employees.find((e) => e.id === aiResult.matchedEmployeeId);
    } else if (!isAutoMode) {
      targetEmp = selectedEmp;
    }

    if (!targetEmp) {
      notify('error', 'Pilih nama karyawan terlebih dahulu untuk absensi manual.');
      return;
    }
    if (!canWrite) return;

    const { type: resolvedType, alreadyComplete } = resolveClockTypeForEmployee(targetEmp.id);
    if (method === 'ai_face' && alreadyComplete) {
      notify(
        'error',
        `${targetEmp.name} sudah mencatat absensi ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} hari ini.`
      );
      return;
    }

    setBusy(true);
    try {
      let frameToSave = snapshot;
      if (!frameToSave && videoRef.current && camActive) {
        frameToSave = captureSafeVideoFrame(videoRef.current, 170000);
      }
      const saved = await persistAttendanceRecord({
        employee: targetEmp,
        method,
        type: method === 'manual' && clockType !== 'auto' ? clockType : resolvedType,
        confidence: aiResult?.confidence ?? 0,
        livenessOk: aiResult?.livenessOk ?? false,
        summary: aiResult?.summary || '',
        frameData: frameToSave,
      });
      if (!saved) return;
      if (method === 'ai_face') {
        setAutoSavedInfo({
          employeeId: targetEmp.id,
          employeeName: targetEmp.name,
          employeeNo: targetEmp.employeeNo,
          position: targetEmp.position,
          type: resolvedType,
          timeLabel: saved.timeLabel,
          status: saved.status,
          confidence: aiResult?.confidence ?? 0,
          photoData: saved.safePhoto,
        });
      }
      stopCamera();
      setSnapshot(saved.safePhoto);
      setAiResult(null);
      await onReload();
      notify(
        'success',
        method === 'manual'
          ? `Absensi manual ${targetEmp.name} diajukan & menunggu persetujuan admin.`
          : `Absensi ${resolvedType === 'in' ? 'Masuk' : 'Pulang'} & foto ${targetEmp.name} tersimpan.`
      );
    } catch {
      notify('error', 'Gagal menyimpan catatan absensi.');
    } finally {
      setBusy(false);
    }
  };

  const inspectAndSaveFaceSample = async (frame: string) => {
    if (!isAdmin || !selectedEmp) return;
    if (!consentChecked) {
      notify('error', 'Centang persetujuan biometrik karyawan terlebih dahulu.');
      return;
    }
    setSnapshot(frame);
    setBusy(true);
    try {
      const resp = await fetch('/api/ai/inspect-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: frame, employeeName: selectedEmp.name }),
      });
      const inspect = await resp.json();
      if (!resp.ok) {
        notify('error', inspect.error || 'Pemeriksaan kualitas foto AI gagal.');
        return;
      }
      if (!inspect.suitable) {
        notify('error', inspect.feedback || 'Foto kurang jelas. Posisikan wajah lurus di tempat terang.');
        return;
      }

      const existingCount = faceSamples.filter((s) => s.employeeId === selectedEmp.id).length;
      const sampleId = safeId('face');
      await createRecord(
        'faceSamples',
        sampleId,
        {
          employeeId: selectedEmp.id,
          employeeName: selectedEmp.name,
          sampleIndex: Math.min(10, existingCount + 1),
          imageData: frame.slice(0, 215000),
          descriptorNote: String(inspect.descriptorNote || '').slice(0, 300),
          consentAt: new Date().toISOString(),
          registeredBy: user.uid,
        },
        false
      );
      await updateRecord('employees', selectedEmp.id, {
        faceRegistered: true,
        faceConsent: true,
      });
      await writeAuditLog(
        user,
        'REGISTER_FACE',
        'absensi',
        `Registrasi wajah ${selectedEmp.name} [${selectedEmp.employeeNo}]`,
        sampleId
      );
      stopCamera();
      await onReload();
      notify('success', `Wajah ${selectedEmp.name} berhasil didaftarkan (${inspect.qualityScore}% kualitas) & terhubung ke database karyawan.`);
    } catch {
      notify('error', 'Gagal mendaftarkan sampel wajah.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterFace = async () => {
    if (!videoRef.current) return;
    const frame = captureSafeVideoFrame(videoRef.current, 210000);
    if (!frame) {
      notify('error', 'Gagal mengambil gambar dari kamera.');
      return;
    }
    await inspectAndSaveFaceSample(frame);
  };

  const handleUploadFaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    try {
      const compressed = await compressImageFile(file, 480, 0.56);
      if (compressed.length > 215000) {
        const smaller = await compressImageFile(file, 360, 0.46);
        await inspectAndSaveFaceSample(smaller);
      } else {
        await inspectAndSaveFaceSample(compressed);
      }
    } catch {
      notify('error', 'File gambar tidak valid.');
    } finally {
      e.target.value = '';
    }
  };

  const handleApproveAtt = async (a: AttendanceRecord, decision: 'approved' | 'rejected') => {
    if (!isAdmin) return;
    try {
      await updateRecord('attendance', a.id, { status: decision });
      await writeAuditLog(user, 'REVIEW_ATTENDANCE', 'absensi', `${a.employeeName} -> ${decision}`, a.id);
      await onReload();
      notify('success', `Absensi ${decision === 'approved' ? 'disetujui' : 'ditolak'}.`);
    } catch {
      notify('error', 'Gagal memperbarui status absensi.');
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmp || !leaveReason.trim()) return;
    setBusy(true);
    try {
      const id = safeId('lv');
      await createRecord('leaveRequests', id, {
        employeeId: selectedEmp.id,
        employeeName: selectedEmp.name,
        userUid: user.uid,
        type: leaveType,
        startDate: leaveStart,
        endDate: leaveEnd,
        reason: leaveReason.trim(),
        status: 'pending',
      });
      await writeAuditLog(user, 'REQUEST_LEAVE', 'absensi', `Pengajuan ${leaveType} ${selectedEmp.name}`, id);
      setLeaveModal(false);
      setLeaveReason('');
      await onReload();
      notify('success', 'Pengajuan izin/cuti berhasil dikirim.');
    } catch {
      notify('error', 'Gagal mengirim pengajuan izin/cuti.');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewLeave = async (lv: LeaveRequest, decision: 'approved' | 'rejected') => {
    if (!isAdmin) return;
    try {
      await updateRecord('leaveRequests', lv.id, { status: decision, reviewedBy: user.uid });
      await writeAuditLog(user, 'REVIEW_LEAVE', 'absensi', `${lv.employeeName} -> ${decision}`, lv.id);
      await onReload();
      notify('success', `Pengajuan ${decision === 'approved' ? 'disetujui' : 'ditolak'}.`);
    } catch {
      notify('error', 'Gagal memproses pengajuan izin.');
    }
  };

  const handleExportAttendanceCsv = () => {
    exportToCsv(
      `rekap-absensi-${todayISO()}`,
      ['Tanggal', 'Jam', 'Kode', 'Nama Karyawan', 'Jabatan', 'Bagian', 'Jenis', 'Metode', 'Skor AI (%)', 'Foto', 'Status', 'GPS'],
      filteredAttendance.map((a) => {
        const emp = empMap.get(a.employeeId);
        return [
          a.date,
          a.timeLabel,
          emp?.employeeNo || '-',
          emp?.name || a.employeeName,
          emp?.position || '-',
          emp?.department || '-',
          a.type === 'in' ? 'Masuk' : 'Pulang',
          a.method === 'ai_face' ? 'AI Wajah' : a.method === 'qr_code' ? 'QR Code' : 'Manual',
          a.method === 'ai_face' ? Math.round(a.confidence || 0) : '-',
          a.photoData ? 'Tersimpan' : 'Tidak Ada',
          ATT_STATUS_LABEL[a.status] || a.status,
          a.gpsLat || a.gpsLng ? `${a.gpsLat}, ${a.gpsLng}` : '-',
        ];
      })
    );
  };

  const today = todayISO();
  const attToday = attendance.filter((a) => a.date === today && a.type === 'in' && a.status !== 'rejected');
  const presentCount = attToday.filter((a) => a.status === 'present' || a.status === 'approved').length;
  const lateCount = attToday.filter((a) => a.status === 'late').length;
  const pendingCount = attendance.filter((a) => a.status === 'manual_pending').length;
  const totalPhotosSaved = attendance.filter((a) => Boolean(a.photoData)).length;

  return (
    <div>
      <PageHeader
        title="Absensi AI Pengenalan Wajah"
        subtitle={`Jam kerja ${settings.workStart}–${settings.workEnd} · Toleransi telat ${settings.lateToleranceMin} menit · Terhubung langsung ke database karyawan & arsip foto`}
        actions={
          <button type="button" onClick={() => void onReload()} className={btnSecondary}>
            <RefreshCw className="w-4 h-4" />
            Muat Ulang Data
          </button>
        }
      />

      {/* Summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Hadir Hari Ini</p>
          <p className="font-mono-num text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{presentCount}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Terlambat</p>
          <p className="font-mono-num text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1">{lateCount}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Wajah Terdaftar</p>
          <p className="font-mono-num text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {employees.filter((e) => e.faceRegistered || faceSamples.some((s) => s.employeeId === e.id)).length} / {employees.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Foto Tersimpan</p>
          <p className="font-mono-num text-2xl font-bold text-indigo-700 dark:text-indigo-400 mt-1">{totalPhotosSaved}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500">Menunggu Persetujuan</p>
          <p className="font-mono-num text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1">{pendingCount}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit mb-5">
        {(
          [
            ['clock', 'Deteksi Wajah AI Otomatis'],
            ['qr', 'QR Code & HP'],
            ...(isAdmin ? [['register', 'Registrasi Wajah Karyawan'] as const] : []),
            ['logs', `Riwayat & Rekap Foto (${attendance.length})`],
            ['leave', `Izin & Cuti (${leaves.length})`],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              stopCamera();
              setTab(k);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
              tab === k
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {tab === 'qr' && (
        <QrAttendancePanel
          user={user}
          settings={settings}
          employees={employees}
          faceSamples={faceSamples}
          attendance={attendance}
          initialQrLink={initialQrLink}
          onClearInitialQrLink={onClearInitialQrLink}
          onReload={onReload}
          notify={notify}
        />
      )}

      {(tab === 'clock' || tab === 'register') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="aspect-video bg-slate-950 rounded-lg overflow-hidden relative flex items-center justify-center">
              {camActive ? (
                <>
                  <video ref={videoRef} playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
                  {tab === 'clock' && autoScanLive && autoRecord && !autoSavedInfo && (
                    <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-950/75 text-white text-[11px] font-medium">
                      <ScanFace className="w-3.5 h-3.5 text-emerald-400" />
                      {busy
                        ? 'Mendeteksi wajah AI...'
                        : `Pindai otomatis dalam ${scanCountdown} dtk`}
                    </div>
                  )}
                </>
              ) : snapshot ? (
                <img
                  src={snapshot}
                  alt="Tangkapan kamera"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center text-slate-400 p-6">
                  <ScanFace className="w-10 h-10 mx-auto mb-2 opacity-60" />
                  <p className="text-xs">Kamera belum diaktifkan</p>
                </div>
              )}
              {busy && (
                <div className="absolute inset-0 bg-slate-950/50 flex flex-col items-center justify-center gap-2 text-white text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                  <span>{tab === 'register' ? 'Memeriksa kualitas wajah AI...' : 'Mencocokkan wajah dengan database karyawan...'}</span>
                </div>
              )}
            </div>

            {camError && <p className="text-xs text-rose-600">{camError}</p>}

            <div className="flex flex-wrap items-center gap-2">
              {!camActive ? (
                <>
                  <button type="button" onClick={startCamera} className={btnPrimary}>
                    <Camera className="w-4 h-4" />
                    {autoSavedInfo ? 'Scan Karyawan Berikutnya' : 'Aktifkan Kamera'}
                  </button>
                  {tab === 'register' && isAdmin && (
                    <label className={`${btnSecondary} ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
                      <Upload className="w-4 h-4" />
                      Pilih Foto Wajah
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleUploadFaceFile}
                        className="hidden"
                        disabled={busy || !selectedEmp}
                      />
                    </label>
                  )}
                </>
              ) : (
                <>
                  {tab === 'clock' ? (
                    <button
                      type="button"
                      onClick={() => void handleCaptureAndVerify(false)}
                      disabled={busy || (!isAutoMode && !selectedEmp)}
                      className={btnPrimary}
                    >
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                      {autoRecord ? 'Pindai Sekarang' : 'Ambil Foto & Verifikasi AI'}
                    </button>
                  ) : (
                    <button type="button" onClick={handleRegisterFace} disabled={busy || !selectedEmp} className={btnPrimary}>
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                      Simpan Sampel Wajah AI
                    </button>
                  )}
                  <button type="button" onClick={stopCamera} className={btnSecondary}>
                    Matikan Kamera
                  </button>
                </>
              )}
              {tab === 'clock' && (
                <button type="button" onClick={fetchGps} className={btnSecondary}>
                  <MapPin className="w-4 h-4" />
                  {gps ? `${gps.lat}, ${gps.lng}` : 'Ambil GPS'}
                </button>
              )}
            </div>

            {tab === 'clock' && geofenceActive && (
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

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <Field label={tab === 'clock' ? 'Mode Deteksi / Karyawan' : 'Pilih Karyawan (Database)'} required>
              <select
                value={tab === 'clock' ? selectedEmpId : selectedEmp?.id || ''}
                onChange={(e) => {
                  setSelectedEmpId(e.target.value);
                  setAutoSavedInfo(null);
                  setAiResult(null);
                }}
                className={inputCls}
              >
                {tab === 'clock' && (
                  <option value={AUTO_DETECT_ID}>
                    Deteksi Otomatis ({registeredCandidates.length} wajah terdaftar)
                  </option>
                )}
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeNo} · {e.name} ({e.position}) {e.faceRegistered ? '· Wajah Terdaftar' : ''}
                  </option>
                ))}
              </select>
            </Field>

            {tab === 'clock' && !isAdmin && registeredCandidates.length === 0 && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg p-3">
                Sampel biometrik wajah hanya dimuat pada sesi Admin/Super Admin. Pilih nama Anda secara manual untuk mengajukan absensi beserta foto.
              </p>
            )}

            {tab === 'clock' ? (
              <>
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

                <div className="space-y-2">
                  <label className="flex items-start gap-2.5 p-3 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoRecord}
                      onChange={(e) => setAutoRecord(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      <strong className="text-blue-800 dark:text-blue-300">Catat Presensi &amp; Foto Otomatis</strong> — Saat wajah cocok (skor &ge; 65%) dan asli, absensi beserta foto langsung tersimpan ke database.
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoScanLive}
                      onChange={(e) => setAutoScanLive(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      <strong>Pindai Otomatis Live (tiap {AUTO_SCAN_INTERVAL_SEC} detik)</strong> — Selama kamera aktif, sistem otomatis memindai tanpa perlu menekan tombol.
                    </span>
                  </label>
                </div>

                {autoSavedInfo && (
                  <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                        Presensi &amp; Foto Tersimpan ke Database
                      </span>
                      <StatusText
                        label={ATT_STATUS_LABEL[autoSavedInfo.status]}
                        tone={autoSavedInfo.status === 'late' ? 'warning' : 'success'}
                      />
                    </div>
                    <div className="flex items-center gap-3">
                      {autoSavedInfo.photoData && (
                        <img
                          src={autoSavedInfo.photoData}
                          alt={autoSavedInfo.employeeName}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-lg object-cover border border-emerald-300 dark:border-emerald-800 shrink-0"
                        />
                      )}
                      <div>
                        <p className="text-slate-900 dark:text-slate-100 font-semibold">
                          {autoSavedInfo.employeeName} ({autoSavedInfo.employeeNo})
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {autoSavedInfo.position} · Absen {autoSavedInfo.type === 'in' ? 'Masuk' : 'Pulang'}
                        </p>
                        <p className="font-mono-num text-[11px] text-slate-600 dark:text-slate-300">
                          Jam {autoSavedInfo.timeLabel} · Skor AI {Math.round(autoSavedInfo.confidence)}%
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {aiResult && (
                  <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Deteksi Wajah</span>
                      <StatusText label={aiResult.faceDetected ? 'Terdeteksi' : 'Tidak Terdeteksi'} tone={aiResult.faceDetected ? 'success' : 'danger'} />
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Uji Keaslian (Liveness)</span>
                      <StatusText label={aiResult.livenessOk ? 'Wajah Asli' : 'Indikasi Spoof'} tone={aiResult.livenessOk ? 'success' : 'danger'} />
                    </div>
                    {aiResult.matchedEmployeeName && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Karyawan Teridentifikasi</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {aiResult.matchedEmployeeName}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-500">Kecocokan</span>
                      <span className="font-mono-num font-semibold">
                        {aiResult.isMatch ? 'Cocok' : 'Tidak Cocok'} ({Math.round(aiResult.confidence)}%)
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200 dark:border-slate-700">
                      {aiResult.summary}
                    </p>
                    {aiResult.warning && <p className="text-amber-700 dark:text-amber-400">{aiResult.warning}</p>}
                    {!autoSavedInfo && aiResult.faceDetected && aiResult.livenessOk && aiResult.isMatch && (
                      <button type="button" onClick={() => handleSaveAttendance('ai_face')} disabled={busy} className={`${btnPrimary} w-full mt-2`}>
                        Catat Absensi AI &amp; Simpan Foto
                      </button>
                    )}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500 mb-2">
                    Jika kamera/AI terkendala, pilih nama karyawan di atas lalu ajukan absensi manual (foto kamera ikut tersimpan jika ada).
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSaveAttendance('manual')}
                    disabled={busy || isAutoMode || !selectedEmp || employees.length === 0 || !canWrite}
                    className={`${btnSecondary} w-full`}
                  >
                    Ajukan Absensi Manual
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-slate-500 leading-relaxed">
                  Pastikan karyawan menghadap lurus ke kamera dengan pencahayaan merata. Anda juga bisa mengunggah foto wajah melalui tombol <strong>Pilih Foto Wajah</strong>. Sampel otomatis terhubung ke profil karyawan di menu <strong>Karyawan</strong>.
                </p>
                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={consentChecked} onChange={(e) => setConsentChecked(e.target.checked)} className="mt-0.5" />
                  <span>Karyawan telah memberikan persetujuan penyimpanan data biometrik wajah untuk keperluan absensi internal.</span>
                </label>
                {selectedEmp && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <p className="text-xs text-slate-500">
                      Sampel tersimpan untuk <strong className="text-slate-900 dark:text-slate-100">{selectedEmp.name}</strong>:{' '}
                      <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                        {faceSamples.filter((s) => s.employeeId === selectedEmp.id).length} foto
                      </span>
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {faceSamples
                        .filter((s) => s.employeeId === selectedEmp.id)
                        .map((s) => (
                          <img
                            key={s.id}
                            src={s.imageData}
                            alt={`Sampel #${s.sampleIndex}`}
                            referrerPolicy="no-referrer"
                            className="w-full aspect-square object-cover rounded-lg border border-slate-200 dark:border-slate-700"
                          />
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="space-y-5">
          {/* Filter bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <Field label="Filter Karyawan">
              <select value={logEmpFilter} onChange={(e) => setLogEmpFilter(e.target.value)} className={inputCls}>
                <option value="">Semua Karyawan ({employees.length})</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeNo} · {e.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Dari Tanggal">
              <input type="date" value={logFrom} onChange={(e) => setLogFrom(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Sampai Tanggal">
              <input type="date" value={logTo} onChange={(e) => setLogTo(e.target.value)} className={inputCls} />
            </Field>
            <button type="button" onClick={handleExportAttendanceCsv} className={`${btnPrimary} w-full`}>
              <Download className="w-4 h-4" />
              Ekspor Rekap CSV
            </button>
          </div>

          {/* Per-Employee Connected Attendance Recap */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Rekap Absensi Terhubung Database Karyawan
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Periode {formatDateID(logFrom)} – {formatDateID(logTo)} · Sinkron otomatis dengan data pegawai, sampel wajah AI, dan foto absensi
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-3 px-4 font-medium">Karyawan</th>
                    <th className="py-3 px-4 font-medium">Jabatan · Bagian</th>
                    <th className="py-3 px-4 font-medium">Wajah AI</th>
                    <th className="py-3 px-4 font-medium text-right">Hadir</th>
                    <th className="py-3 px-4 font-medium text-right">Telat</th>
                    <th className="py-3 px-4 font-medium text-right">Pulang</th>
                    <th className="py-3 px-4 font-medium text-right">Foto</th>
                    <th className="py-3 px-4 font-medium">Absensi Terakhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {employeeRecapRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                        Belum ada data karyawan di database.
                      </td>
                    </tr>
                  ) : (
                    employeeRecapRows.map((row) => (
                      <tr key={row.emp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            {row.thumb ? (
                              <img
                                src={row.thumb}
                                alt={row.emp.name}
                                referrerPolicy="no-referrer"
                                className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[11px] font-semibold text-slate-500 shrink-0">
                                {row.emp.name.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{row.emp.name}</p>
                              <p className="font-mono-num text-[11px] text-slate-500">{row.emp.employeeNo}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                          {row.emp.position} · {row.emp.department}
                        </td>
                        <td className="py-3 px-4">
                          <StatusText
                            label={row.emp.faceRegistered || row.samplesCount > 0 ? `Aktif (${row.samplesCount})` : 'Belum'}
                            tone={row.emp.faceRegistered || row.samplesCount > 0 ? 'success' : 'neutral'}
                          />
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          {row.presentCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-amber-700 dark:text-amber-400">
                          {row.lateCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-700 dark:text-slate-300">
                          {row.outCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-xs text-indigo-700 dark:text-indigo-400">
                          {row.photosCount}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                          {row.latestLog
                            ? `${formatDateID(row.latestLog.date)} · ${row.latestLog.timeLabel} (${row.latestLog.type === 'in' ? 'Masuk' : 'Pulang'})`
                            : 'Belum ada'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detailed Attendance Logs with Saved Photos */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Riwayat Absensi &amp; Foto Tersimpan ({filteredAttendance.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-3 px-4 font-medium">Foto</th>
                    <th className="py-3 px-4 font-medium">Tanggal · Jam</th>
                    <th className="py-3 px-4 font-medium">Karyawan</th>
                    <th className="py-3 px-4 font-medium">Jenis · Metode</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Aksi Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredAttendance.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                        Belum ada riwayat absensi pada filter ini.
                      </td>
                    </tr>
                  ) : (
                    filteredAttendance.map((a) => {
                      const emp = empMap.get(a.employeeId);
                      return (
                        <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4">
                            {a.photoData ? (
                              <button
                                type="button"
                                onClick={() => setPreviewAtt(a)}
                                className="group relative block w-10 h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                                title="Lihat foto & detail absensi"
                              >
                                <img
                                  src={a.photoData}
                                  alt={a.employeeName}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                                <ImageIcon className="w-4 h-4" />
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono-num text-xs whitespace-nowrap">
                            {formatDateID(a.date)} · {a.timeLabel}
                          </td>
                          <td className="py-3 px-4">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {emp?.name || a.employeeName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {emp ? `${emp.employeeNo} · ${emp.position}` : 'ID: ' + a.employeeId}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                            <p>
                              {a.type === 'in' ? 'Masuk' : 'Pulang'} ·{' '}
                              {a.method === 'ai_face'
                                ? `AI (${Math.round(a.confidence || 0)}%)`
                                : a.method === 'qr_code'
                                  ? 'QR Code'
                                  : 'Manual'}
                            </p>
                            {(a.gpsLat || a.gpsLng) ? (
                              <p className="text-[11px] text-slate-400 font-mono-num">
                                GPS: {a.gpsLat}, {a.gpsLng}
                              </p>
                            ) : null}
                          </td>
                          <td className="py-3 px-4">
                            <StatusText label={ATT_STATUS_LABEL[a.status] || a.status} tone={statusTone(a.status)} />
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              {a.photoData && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewAtt(a)}
                                  className="px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                                >
                                  Lihat Foto
                                </button>
                              )}
                              {isAdmin && a.status === 'manual_pending' && (
                                <>
                                  <button type="button" onClick={() => handleApproveAtt(a, 'approved')} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer" title="Setujui">
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button type="button" onClick={() => handleApproveAtt(a, 'rejected')} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer" title="Tolak">
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'leave' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setLeaveModal(true)} className={btnPrimary}>Ajukan Izin / Sakit / Cuti</button>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Karyawan</th>
                  <th className="py-3 px-4 font-medium">Jenis · Tanggal</th>
                  <th className="py-3 px-4 font-medium">Alasan</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {leaves.length === 0 ? (
                  <tr><td colSpan={5} className="py-10 text-center text-xs text-slate-400">Belum ada pengajuan izin atau cuti.</td></tr>
                ) : (
                  leaves.map((lv) => (
                    <tr key={lv.id}>
                      <td className="py-3 px-4 text-xs font-medium">{lv.employeeName}</td>
                      <td className="py-3 px-4 text-xs capitalize text-slate-600 dark:text-slate-400">
                        {lv.type} · {formatDateID(lv.startDate)} – {formatDateID(lv.endDate)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">{lv.reason}</td>
                      <td className="py-3 px-4"><StatusText label={lv.status} tone={statusTone(lv.status)} /></td>
                      <td className="py-3 px-4 text-right">
                        {isAdmin && lv.status === 'pending' && (
                          <div className="inline-flex gap-1">
                            <button type="button" onClick={() => handleReviewLeave(lv, 'approved')} className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"><Check className="w-3.5 h-3.5" /></button>
                            <button type="button" onClick={() => handleReviewLeave(lv, 'rejected')} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Photo Preview Modal */}
      <Modal
        open={Boolean(previewAtt)}
        title={previewAtt ? `Foto Absensi · ${previewAtt.employeeName}` : 'Foto Absensi'}
        onClose={() => setPreviewAtt(null)}
      >
        {previewAtt && (() => {
          const emp = empMap.get(previewAtt.employeeId);
          return (
            <div className="space-y-4">
              {previewAtt.photoData && (
                <img
                  src={previewAtt.photoData}
                  alt={previewAtt.employeeName}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-96 object-contain rounded-lg bg-slate-950 border border-slate-200 dark:border-slate-700"
                />
              )}
              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg p-3.5">
                <div>
                  <p className="text-slate-500">Karyawan</p>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {emp?.name || previewAtt.employeeName}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {emp ? `${emp.employeeNo} · ${emp.position}` : '-'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Waktu</p>
                  <p className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                    {formatDateID(previewAtt.date)} · {previewAtt.timeLabel}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Absen {previewAtt.type === 'in' ? 'Masuk' : 'Pulang'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Metode &amp; Skor AI</p>
                  <p className="font-medium text-slate-900 dark:text-slate-100">
                    {previewAtt.method === 'ai_face'
                      ? `AI Wajah (${Math.round(previewAtt.confidence || 0)}%)`
                      : previewAtt.method === 'qr_code'
                        ? 'QR Code Kamera / HP'
                        : 'Manual'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Status</p>
                  <StatusText label={ATT_STATUS_LABEL[previewAtt.status] || previewAtt.status} tone={statusTone(previewAtt.status)} />
                </div>
                {(previewAtt.gpsLat || previewAtt.gpsLng) ? (
                  <div className="col-span-2">
                    <p className="text-slate-500">Lokasi GPS</p>
                    <p className="font-mono-num text-slate-800 dark:text-slate-200">
                      {previewAtt.gpsLat}, {previewAtt.gpsLng}
                    </p>
                  </div>
                ) : null}
                {previewAtt.aiSummary && (
                  <div className="col-span-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                    <p className="text-slate-500 mb-0.5">Catatan Verifikasi AI</p>
                    <p className="text-slate-700 dark:text-slate-300">{previewAtt.aiSummary}</p>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal open={leaveModal} title="Ajukan Izin / Sakit / Cuti" onClose={() => setLeaveModal(false)}>
        <form onSubmit={handleSubmitLeave} className="space-y-4">
          <Field label="Karyawan" required>
            <select value={selectedEmp?.id || ''} onChange={(e) => setSelectedEmpId(e.target.value)} className={inputCls}>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeNo} · {e.name}</option>)}
            </select>
          </Field>
          <Field label="Jenis Pengajuan" required>
            <select value={leaveType} onChange={(e) => setLeaveType(e.target.value as 'izin' | 'sakit' | 'cuti')} className={inputCls}>
              <option value="izin">Izin</option>
              <option value="sakit">Sakit</option>
              <option value="cuti">Cuti</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Mulai"><input type="date" value={leaveStart} onChange={(e) => setLeaveStart(e.target.value)} className={inputCls} /></Field>
            <Field label="Selesai"><input type="date" value={leaveEnd} onChange={(e) => setLeaveEnd(e.target.value)} className={inputCls} /></Field>
          </div>
          <Field label="Alasan" required>
            <textarea rows={3} value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} className={inputCls} required />
          </Field>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setLeaveModal(false)} className={btnSecondary}>Batal</button>
            <button type="submit" disabled={busy} className={btnPrimary}>Kirim Pengajuan</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
